"""A cheap English sentence ranker, trained on the English CheckThat! Task 1 split."""

import csv
import json
import re

import numpy as np
from data import FILES, OUT, fetch
from scipy.special import expit
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    f1_score,
    precision_recall_fscore_support,
)

BASE = "https://huggingface.co/datasets/iai-group/clef2024_checkthat_task1_en/resolve/75531a15456868b6929b459fc00524b926e8e05a/data/"
for part, digest in {
    "train": "e6a4b76c210dfd9eaaed917d29983ac8fe68cc99b29969677335639921d6df8f",
    "dev": "693f75c07cb9f8ab00746e3cd7d447ebe676a00e3fd7bf317b1bd6544eaefa95",
    "test": "41aab60b5f06f3673e1263251a9e6e36f3dbc46a12e9c35cc816388201caa1d0",
}.items():
    FILES[part + ".tsv"] = (BASE + part + ".tsv", digest)


def tokens(s):
    return re.findall("[a-z]+|[0-9]+|[%$?]", s.lower())


def features(s):
    t = ["#" if w.isdigit() else w for w in tokens(s)]
    return (
        t
        + [a + " " + b for a, b in zip(t, t[1:])]
        + [f"len>{n}" for n in (4, 8, 12, 16, 22, 30, 45) if len(t) > n]
    )


def load():
    seen = set()
    splits = {}
    for name in ("test", "dev", "train"):
        docs, labels = [], []
        with fetch(name + ".tsv").open() as f:
            for row in csv.DictReader(f, delimiter="\t"):
                text = row["Text"]
                key = tuple(tokens(text))
                if not key or key in seen:
                    continue
                seen.add(key)
                docs.append(text)
                labels.append(int(row["class_label"] == "Yes"))
        splits[name] = docs, np.array(labels)
    return splits


def run():
    data = load()
    train, y = data["train"]
    dev, yd = data["dev"]
    test, yt = data["test"]
    tf = TfidfVectorizer(analyzer=features, min_df=5, sublinear_tf=True)
    x = tf.fit_transform(train)
    v = tf.transform(dev)
    candidates = []
    for c in (0.5, 2, 8):
        clf = LogisticRegression(max_iter=500, C=c).fit(x, y)
        s = clf.predict_proba(v)[:, 1]
        for t in np.arange(15, 76, 2) / 100:
            candidates.append((f1_score(yd, s >= t), t, clf))
    valid, threshold, model = max(candidates, key=lambda r: r[0])
    probs = expit(model.decision_function(tf.transform(test)))
    pred = probs >= threshold
    p, r, f1, _ = precision_recall_fscore_support(yt, pred, average="binary")
    stats = dict(
        train=len(y),
        dev=len(yd),
        test=len(yt),
        positives=int(yt.sum()),
        dev_f1=valid,
        precision=p,
        recall=r,
        f1=f1,
        macro=f1_score(yt, pred, average="macro"),
        ap=average_precision_score(yt, probs),
        all_yes=f1_score(yt, np.ones_like(yt)),
        threshold=threshold,
        C=model.C,
    )
    terms = {
        w: [round(float(i), 7), round(float(c), 7)]
        for w, i, c in zip(tf.get_feature_names_out(), tf.idf_, model.coef_[0])
    }
    out = dict(intercept=float(model.intercept_[0]), terms=terms)
    (OUT / "triage.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    (OUT / "triage-report.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(stats)


if __name__ == "__main__":
    run()
