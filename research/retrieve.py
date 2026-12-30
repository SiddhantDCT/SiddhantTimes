"""Closed-corpus retrieval, then cross-encoding with frozen MiniLM."""

import json
import re
import unicodedata
from collections import Counter

import numpy as np
from embed import CACHE, Encoder, passage, quantize
from scipy.sparse import csr_matrix

STOP = set(
    "a an the of for or and from with by is was were be are to that has have had as at it on in its his her he she this into their been being they who which s did do does".split()
)
NEG = set("not never no neither without nor cannot t".split())


def words(s):
    return re.findall(
        "[a-z0-9]+",
        unicodedata.normalize("NFD", s.lower()).encode("ascii", "ignore").decode(),
    )


def terms(s):
    return [v for v in words(s) if v not in STOP]


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-8)


class Index:
    def __init__(self, ps):
        counts = [Counter(terms(passage(p))) for p in ps]
        freq = Counter()
        for c in counts:
            freq.update(c.keys())
        n = len(ps)
        self.vocab = {w: i for i, w in enumerate(freq)}
        self.idfs = np.log((n + 1) / (np.array(list(freq.values())) + 0.5))
        self.unseen = np.log((n + 1) / 0.5)
        mean = sum(map(sum, (c.values() for c in counts))) / n
        mat = []
        indices = []
        indptr = [0]
        for c in counts:
            norm = 1.2 * (0.25 + 0.75 * sum(c.values()) / mean)
            for w, count in c.items():
                i = self.vocab[w]
                mat.append(self.idfs[i] * count * 2.2 / (count + norm))
                indices.append(i)
            indptr.append(len(mat))
        self.matrix = csr_matrix(
            (np.array(mat, dtype="float32"), indices, indptr), shape=(n, len(freq))
        ).T.tocsr()

    def lookup(self, w):
        return self.idfs[self.vocab[w]] if w in self.vocab else self.unseen

    def query(self, c):
        ww = set(terms(c))
        return [self.vocab[x] for x in sorted(ww) if x in self.vocab], max(
            1.0, sum(self.lookup(w) for w in ww)
        )

    def score(self, claims):
        queries = [self.query(q) for q in claims]
        rows = []
        cols = []
        weights = []
        for i, (ids, scale) in enumerate(queries):
            rows.extend([i] * len(ids))
            cols.extend(ids)
            weights.extend([1 / scale] * len(ids))
        x = csr_matrix(
            (np.array(weights, dtype="float32"), (rows, cols)),
            shape=(len(queries), self.matrix.shape[0]),
        )
        return (x @ self.matrix).toarray()


def top(x, n):
    sel = np.argpartition(-x, n - 1, axis=1)[:, :n]
    vals = np.take_along_axis(x, sel, 1)
    return np.take_along_axis(sel, np.argsort(-vals, axis=1), 1)


def retrieve(name):
    d = json.loads((CACHE / f"{name}.json").read_text())
    qs = d["questions"]
    ps = d["passages"]
    idx = Index(ps)
    vectors = unit(quantize(np.load(CACHE / f"{name}-docs.npy")).astype("float32"))
    claims = np.load(CACHE / f"{name}-claims.npy")
    rank = []
    pairs = []
    vals = []
    for i in range(0, len(qs), 128):
        batch = qs[i : i + 128]
        dense = claims[i : i + 128] @ vectors.T
        bm = idx.score([q[0] for q in batch])
        ordered = np.stack(
            [top(s, 10) for s in (bm, dense, 0.48 * bm + 0.52 * dense)], 1
        )
        rank.append(ordered)
        for j, (_, y, gold, _) in enumerate(batch):
            if name == "train":
                # One annotated pair and one challenging non-annotated retrieval per example.
                ids = [
                    gold[0],
                    next(
                        (k for k in ordered[j, 2] if k not in gold),
                        next(k for k in range(len(ps)) if k not in gold),
                    ),
                ]
            else:
                ids = list(ordered[j, 2, :4])
            pairs.append(ids)
            vals.append([[bm[j, k], dense[j, k]] for k in ids])
    pairs = np.array(pairs)
    np.savez(
        CACHE / f"{name}-rank.npz",
        rank=np.concatenate(rank),
        pairs=pairs,
        features=np.array(vals),
    )
    print(name, "ranked", pairs.shape, flush=True)
    return d, pairs


def token_stats(model, pairs):
    # Similarity between each contextualized claim token and its best aligned source token.
    enc = [model.t.encode(a, b) for a, b in pairs]
    result = np.zeros((len(pairs), 384 + 8), dtype="float32")
    keys = sorted(range(len(enc)), key=lambda j: len(enc[j].ids))
    for k in range(0, len(keys), 24):
        sel = keys[k : k + 24]
        m = len(enc[sel[-1]].ids)
        ids = np.zeros((len(sel), m), dtype="int64")
        split = []
        for r, j in enumerate(sel):
            tok = enc[j]
            ids[r, : len(tok.ids)] = tok.ids
            split.append(tok.type_ids.index(1))
        mask = (ids > 0).astype("int64")
        h = model.model.run(
            None,
            dict(input_ids=ids, attention_mask=mask, token_type_ids=np.zeros_like(ids)),
        )[0]
        result[sel, :384] = unit((h * mask[:, :, None]).sum(1))
        for r, j in enumerate(sel):
            t = split[r]
            z = unit(h[r, : len(enc[j].ids) - 1])
            a = z[1 : t - 1] @ z[t:].T
            if a.size:
                for offset, v in [(384, a.max(1)), (388, a.max(0))]:
                    result[j, offset : offset + 4] = [
                        v.mean(),
                        v.min(),
                        v.max(),
                        v.std(),
                    ]
        if k % 2400 == 0:
            print("pair", k, len(keys), flush=True)
    return result


if __name__ == "__main__":
    enc = Encoder()
    for name in ("train", "eval"):
        d, ids = retrieve(name)
        pairs = [
            (passage(d["passages"][k]), q[0])
            for q, row in zip(d["questions"], ids)
            for k in row
        ]
        # Bound peak memory when tokenizing many pairs.
        features = [
            token_stats(enc, pairs[k : k + 12000]) for k in range(0, len(pairs), 12000)
        ]
        np.save(
            CACHE / f"{name}-cross.npy", np.vstack(features).reshape(*ids.shape, -1)
        )
