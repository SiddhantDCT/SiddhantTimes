"""Portable inference on a batch of shortlists. No test labels or archived logits."""

import json

import numpy as np
import onnxruntime as ort
from data import OUT, fetch
from embed import Encoder, passage
from retrieve import Index, terms, token_stats
from scipy.special import softmax
from tokenizers import Tokenizer
from train import lexical, pool


def compact(features, w):
    x = np.clip((features - w["mean"]) / w["scale"], -5, 5)

    def run(net):
        h = x
        for i, (weight, bias) in enumerate(net):
            h = h @ np.asarray(weight).T + bias
            if i < len(net) - 1:
                h = np.maximum(0, h)
        return h

    return x, np.mean([run(net) for net in w["nets"]], 0)


def stacked(x, weights):
    return softmax(x @ np.asarray(weights["coef"]).T + weights["bias"], axis=-1)


class Reader:
    def __init__(self):
        self.encoder = Encoder()
        self.docs = json.loads((OUT / "passages.json").read_text())
        self.index = Index(self.docs)
        self.w = json.loads((OUT / "verifier.json").read_text())
        self.tok = Tokenizer.from_file(str(fetch("nli.json")))
        self.tok.no_padding()
        self.tok.enable_truncation(max_length=128)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        self.nli = ort.InferenceSession(
            str(fetch("nli.onnx")), opts, providers=["CPUExecutionProvider"]
        )

    def cross(self, pairs):
        enc = self.tok.encode_batch(pairs)
        out = np.empty((len(pairs), 3))
        order = sorted(range(len(enc)), key=lambda i: len(enc[i].ids))
        for i in range(0, len(order), 16):
            batch = order[i : i + 16]
            ids = np.ones((len(batch), len(enc[batch[-1]].ids)), dtype="int64")
            for k, j in enumerate(batch):
                ids[k, : len(enc[j].ids)] = enc[j].ids
            z = self.nli.run(
                None, dict(input_ids=ids, attention_mask=(ids != 1).astype("int64"))
            )[0]
            out[batch] = z[:, [1, 0, 2]]
            if i % 640 == 0 and len(order) > 640:
                print("NLI", i, len(order), flush=True)
        return out

    def compare(self, claims, docs, values):
        n, k = values.shape[:2]
        pairs = [(passage(d), q) for q, row in zip(claims, docs) for d in row]
        extra = np.asarray(
            [[lexical(q, d) for d in row] for q, row in zip(claims, docs)]
        )
        tok = token_stats(self.encoder, pairs).reshape(n, k, -1)
        x, a = compact(np.concatenate([tok, values, extra], axis=2), self.w)
        b = self.cross(pairs).reshape(n, k, 3)
        xa, ia = pool(a, values)
        xb, ib = pool(b, values)
        return dict(
            compact=stacked(xa, self.w),
            combined=stacked(np.column_stack([xa, xb]), self.w["deep"]),
            nli=softmax(b[:, 0], axis=-1),
            pooled=np.column_stack([xa, xb]),
            features=x,
            logits=a,
            second=b,
            lead=ib,
        )

    def supplied(self, claims, docs):
        idx = self.index
        avg = np.mean([len(terms(passage(p))) for p in self.docs])

        def bm(q, p):
            t = terms(passage(p))
            norm = 1.2 * (0.25 + 0.75 * len(t) / avg)
            ws = set(terms(q))
            return sum(
                idx.lookup(w) * t.count(w) * 2.2 / (t.count(w) + norm) for w in ws
            ) / max(1, sum(idx.lookup(w) for w in ws))

        lexical = np.array([[bm(q, p) for p in row] for q, row in zip(claims, docs)])
        qv = self.encoder.encode(claims)
        dv = self.encoder.encode([passage(p) for row in docs for p in row]).reshape(
            len(qv), -1, 384
        )
        dense = np.einsum("ij,ikj->ik", qv, dv)
        sel = np.argsort(-(0.48 * lexical + 0.52 * dense), axis=1, kind="stable")[:, :3]
        subset = [[row[j] for j in ids] for row, ids in zip(docs, sel)]
        return self.compare(
            claims,
            subset,
            np.stack(
                [a[np.arange(len(sel))[:, None], sel] for a in [lexical, dense]], -1
            ),
        )
