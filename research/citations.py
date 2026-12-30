"""Train a pairwise citation selector independently of the existing verdicts."""

import json

import numpy as np
from data import CACHE, OUT, key
from reader import compact
from retrieve import Encoder, Index, passage, token_stats, top, unit
from sklearn.linear_model import LogisticRegression
from train import lexical


def candidates(d):
    """Rebuild query ranks against the shipped bytes. Test labels are unused here."""
    ps = d["passages"]
    queries = [a[0] for a in d["questions"]]
    assert ps == json.loads((OUT / "passages.json").read_text())
    vectors = np.fromfile(OUT / "index.bin", np.int8).reshape(-1, 384)
    docs = unit(vectors.astype("float32"))
    idx = Index(ps)
    encoder = Encoder()
    path = CACHE / "citation-query.npy"
    if not path.exists():
        np.save(path, encoder.encode(queries))
    qv = np.load(path)
    ranks, vals = [], []
    for start in range(0, len(queries), 128):
        bm = idx.score(queries[start : start + 128])
        cos = qv[start : start + 128] @ docs.T
        ids = top(0.48 * bm + 0.52 * cos, 3)
        ranks.append(ids)
        vals.append(np.stack([np.take_along_axis(x, ids, 1) for x in (bm, cos)], -1))
    rank = np.vstack(ranks)
    pairs = [(passage(ps[j]), q) for q, row in zip(queries, rank) for j in row]
    features = []
    for start in range(0, len(pairs), 3000):
        path = CACHE / f"citation-{start}.npy"
        if not path.exists():
            np.save(path, token_stats(encoder, pairs[start : start + 3000]))
        features.append(np.load(path))
        print("encoded", start, flush=True)
    cross = np.vstack(features).reshape(len(queries), 3, -1)
    lex = [[lexical(q, ps[j]) for j in row] for q, row in zip(queries, rank)]
    X = np.concatenate([cross, np.vstack(vals), lex], -1)
    model = json.loads((OUT / "verifier.json").read_text())
    x, out = compact(X, model)
    margin = out[:, :, :2] - out[:, :, 2:]
    return rank, np.concatenate(
        [x[:, :, 384:], margin, margin.max(-1, keepdims=True)], -1
    )


def fit(X, gold):
    delta = np.array(
        [
            row[j] - row[k]
            for row, g in zip(X, gold)
            for j in range(3)
            if g[j]
            for k in range(3)
            if not g[k]
        ]
    )
    # Rank within a query. Mirror each comparison to avoid position and class bias.
    clf = LogisticRegression(C=0.1, fit_intercept=False, max_iter=1000)
    clf.fit(np.vstack([delta, -delta]), np.repeat([1, 0], len(delta)))
    return clf.coef_[0].round(8), len(delta)


def evaluate(d, rank, x):
    n = d["valid"]
    questions = d["questions"]
    pages = d["passages"]
    validation, test = questions[:n], questions[n:]

    # The split prevents both claim and page memorization across folds.
    def disjoint(a, b):
        assert not set(key(t[0]) for t in a).intersection(key(t[0]) for t in b)
        assert not {key(pages[i][0]) for t in a for i in t[2]}.intersection(
            key(pages[i][0]) for t in b for i in t[2]
        )

    disjoint(validation, test)
    mask = np.array([r[1] != 2 for r in validation])
    gold = np.array([[k in q[2] for k in row] for row, q in zip(rank[:n], validation)])
    weights, comparisons = fit(x[:n][mask], gold[mask])
    (OUT / "ranker.json").write_text(json.dumps(weights.tolist()) + "\n")
    score = x[n:] @ weights
    order = np.argsort(-score, axis=1, kind="stable")
    result = np.take_along_axis(rank[n:], order, axis=1)
    audit = json.loads((OUT / "audit.json").read_text())
    for a, (q, y, g, uid) in zip(audit, test, strict=True):
        assert (a[0], a[1], a[2], a[3]) == (uid, q, y, g if y != 2 else [])
    (OUT / "citations.json").write_text(
        json.dumps(result.tolist(), separators=(",", ":")) + "\n"
    )
    y = np.array([a[2] for a in audit])
    ok = np.argmax([a[8] for a in audit], axis=1) == y
    doc = y != 2
    groups = [pages[t[2][0]][0] for t in test]
    ids = np.unique(groups, return_inverse=True)[1]

    # Paired cluster bootstrap. Keep claims from a common page in one resampling unit.
    def interval(values, eligible):
        sums = np.bincount(ids, weights=values * eligible)
        sizes = np.bincount(ids, weights=eligible)
        rng = np.random.default_rng(94)
        boot = []
        for _ in range(2000):
            j = rng.integers(0, len(sizes), len(sizes))
            boot.append(sums[j].sum() / sizes[j].sum())
        return np.percentile(boot, [2.5, 97.5]).tolist()

    systems = {}
    hits = {}
    for label, guesses in {
        "hybrid": rank[n:, 0],
        "compact": [a[4] for a in audit],
        "nli": [a[7] for a in audit],
        "reranked": result[:, 0],
    }.items():
        hit = np.array([j in t[3] for j, t in zip(guesses, audit)])
        hits[label] = hit
        systems[label] = dict(recall=hit[doc].mean(), joint=(ok & (hit | ~doc)).mean())
    delta = hits["reranked"].astype(int) - hits["nli"]
    recall = np.mean(
        [
            bool(set(t[3]).intersection(row))
            for t, row in zip(audit, result)
            if t[2] != 2
        ]
    )
    stats = dict(
        training_claims=int(mask.sum()),
        comparisons=comparisons,
        queries=len(test),
        verifiable=int(doc.sum()),
        top3=recall,
        methods=systems,
        rescued=int((delta == 1).sum()),
        lost=int((delta == -1).sum()),
        delta_ci=interval(delta, doc),
        joint_delta_ci=interval(delta * ok, np.ones(len(test))),
        accuracy_ci=interval(ok, np.ones(len(test))),
    )
    (OUT / "ranking-report.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(stats)


if __name__ == "__main__":
    data = json.loads((CACHE / "eval.json").read_text())
    rank, X = candidates(data)
    evaluate(data, rank, X)
