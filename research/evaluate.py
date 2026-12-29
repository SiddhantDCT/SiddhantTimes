"""Score end-to-end verification, retrieval and ablations. Test labels never fit a model."""

import json
import numpy as np
from scipy.special import softmax
from sklearn.metrics import accuracy_score, f1_score, confusion_matrix, log_loss
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from train import pool, summary
from data import CACHE, OUT


def scores(y, p):
    pred = p.argmax(1)
    conf = p.max(1)
    correct = y == pred
    buckets = np.minimum((conf * 10).astype(int), 9)
    bins = []
    for j in range(10):
        mask = buckets == j
        if mask.any():
            bins.append(
                [int(mask.sum()), float(conf[mask].mean()), float(correct[mask].mean())]
            )
    return dict(
        accuracy=float(correct.mean()),
        macro=float(f1_score(y, pred, average="macro")),
        confusion=confusion_matrix(y, pred, labels=[0, 1, 2]).tolist(),
        nll=float(log_loss(y, p)),
        bins=bins,
        brier=float(((p - np.eye(3)[y]) ** 2).sum(1).mean()),
        ece=sum(n * abs(c - a) for n, c, a in bins) / len(y),
    )


def evaluate():
    d = json.loads((CACHE / "eval.json").read_text())
    n = d["valid"]
    train = json.loads((CACHE / "train.json").read_text())
    qs = d["questions"][n:]
    y = np.array([q[1] for q in qs])
    ranks = np.load(CACHE / "eval-rank.npz")
    pred = np.load(CACHE / "pred.npz")
    m = json.loads((OUT / "verifier.json").read_text())
    v = pred["values"][n:]
    l = pred["logits"].mean(0)[n:]

    def decide(z, values):
        x, best = pool(z, values)
        return softmax(x @ np.array(m["coef"]).T + np.array(m["bias"]), axis=1), best

    proba, best = decide(l[:, :3], v[:, :3])
    sel = np.array([[j for j in range(4) if j != i] for i in best])
    ix = np.arange(len(qs))[:, None]
    removed, _ = decide(l[ix, sel], v[ix, sel])
    # Claim-only and lexical retrieval baselines.
    vect = TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)
    a = vect.fit_transform(q[0] for q in train["questions"])
    b = vect.transform(q[0] for q in qs)
    clf = LogisticRegression(max_iter=400, random_state=42)
    base = clf.fit(a, [q[1] for q in train["questions"]]).predict_proba(b)
    ret = {}
    for i, key in enumerate(["BM25", "MiniLM", "Hybrid"]):
        rank = ranks["rank"][n:, i]
        hits = np.array([[k in q[2] for k in row] for q, row in zip(qs, rank)])[y != 2]
        ret[key] = dict(
            n=len(hits),
            r1=float(hits[:, 0].mean()),
            r3=float(hits[:, :3].any(1).mean()),
            r10=float(hits.any(1).mean()),
            mrr=float((hits / np.arange(1, 11)).max(1).mean()),
        )
    evidence = ranks["pairs"][n:][np.arange(len(qs)), best]
    found = np.array([j in q[2] for j, q in zip(evidence, qs)])
    p = proba.argmax(1)
    ok = p == y
    selective = []
    for t in [0.0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]:
        use = proba.max(1) >= t
        if use.any():
            selective.append(
                [t, float(use.mean()), float(ok[use].mean()), int(use.sum())]
            )
    # Cluster resample by first annotated page, not by token or training seed.
    titles = [d["passages"][q[2][0]][0] for q in qs]
    inv = np.unique(titles, return_inverse=True)[1]
    freq = np.bincount(inv)
    correct = np.bincount(inv, weights=ok)
    rng = np.random.default_rng(24)
    boots = []
    for _ in range(2000):
        ids = rng.integers(0, len(freq), len(freq))
        boots.append(correct[ids].sum() / freq[ids].sum())
    report = dict(
        train=len(train["questions"]),
        validation=n,
        test=len(qs),
        passages=len(d["passages"]),
        pages=len(set(p[0] for p in d["passages"])),
        retrieval=ret,
        claim_only=scores(y, base),
        first_pair=scores(y, softmax(l[:, 0], axis=1)),
        system=scores(y, proba),
        ci=summary(np.percentile(boots, [2.5, 97.5])),
        clusters=len(freq),
        selective=selective,
        joint=float(np.mean(ok & (found | (y == 2)))),
        lead_recall=float(found[y != 2].mean()),
        removal=dict(
            flips=float(np.mean(p != removed.argmax(1))),
            accuracy=float(np.mean(y == removed.argmax(1))),
            drop=float(np.mean(proba.max(1) - removed[np.arange(len(p)), p])),
        ),
        single_seeds=[
            float(np.mean(decide(z[n:, :3], v[:, :3])[0].argmax(1) == y))
            for z in pred["logits"]
        ],
    )
    (OUT / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    # Keep candidate IDs and predictions in a separate file from the runtime.
    rows = [
        [
            q[3],
            q[0],
            q[1],
            q[2] if q[1] != 2 else [],
            int(j),
            [round(float(e), 5) for e in r],
            int(u),
        ]
        for q, j, r, u in zip(qs, evidence, proba, removed.argmax(1))
    ]
    (OUT / "audit.json").write_text(
        json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    )
    print(
        report["system"],
        report["claim_only"]["macro"],
        report["retrieval"],
        report["joint"],
        report["removal"],
    )


if __name__ == "__main__":
    evaluate()
