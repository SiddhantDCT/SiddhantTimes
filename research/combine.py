"""Fit a two-reader stack on validation only and compare on the same test queries."""

import json

import numpy as np
from data import CACHE, OUT
from evaluate import scores
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression
from train import pool, summary


def main():
    d = json.loads((CACHE / "eval.json").read_text())
    n = d["valid"]
    y = np.array([q[1] for q in d["questions"]])
    data = np.load(CACHE / "pred.npz")
    z = data["logits"].mean(0)
    v = data["values"]
    b = np.load(CACHE / "second.npy")

    def featurize(a, b, vals):
        x, _ = pool(a, vals)
        u, lead = pool(b, vals)
        return np.column_stack([x, u]), lead

    X, lead = featurize(z[:, :3], b[:, :3], v[:, :3])
    clf = LogisticRegression(C=2, max_iter=1000).fit(X[:n], y[:n])
    prob = clf.predict_proba(X)[n:]
    label = y[n:]
    sel = np.array([[j for j in range(4) if j != i] for i in lead])
    ix = np.arange(len(y))[:, None]
    without = clf.predict_proba(featurize(z[ix, sel], b[ix, sel], v[ix, sel])[0])[n:]
    cfg = json.loads((OUT / "verifier.json").read_text())
    cfg["deep"] = dict(coef=summary(clf.coef_), bias=summary(clf.intercept_))
    (OUT / "verifier.json").write_text(
        json.dumps(cfg, separators=(",", ":"), allow_nan=False)
    )
    report = json.loads((OUT / "report.json").read_text())
    pairs = np.load(CACHE / "eval-rank.npz")["pairs"]
    ids = pairs[np.arange(len(y)), lead][n:]
    found = np.array([j in q[2] for j, q in zip(ids, d["questions"][n:])])
    ok = prob.argmax(1) == label
    report["deep"] = scores(label, prob)
    report["nli_only"] = scores(label, softmax(b[n:, 0], axis=1))
    report["deep"].update(
        lead_recall=float(found[label != 2].mean()),
        joint=float((ok & (found | (label == 2))).mean()),
        removal_accuracy=float(np.mean(without.argmax(1) == label)),
        flips=float(np.mean(prob.argmax(1) != without.argmax(1))),
    )
    rows = json.loads((OUT / "audit.json").read_text())
    for row, j, p, other in zip(rows, ids, prob, without.argmax(1)):
        row[7:] = [int(j), [round(float(v), 5) for v in p], int(other)]
    (OUT / "audit.json").write_text(
        json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    )
    (OUT / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n"
    )
    print(report["deep"])


if __name__ == "__main__":
    main()
