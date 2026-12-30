"""Evaluate supervised climate adaptation on held-out groups with evidence purging."""

import json
import re

import numpy as np
from data import CACHE, OUT
from evaluate import scores
from scipy.sparse.csgraph import connected_components
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from transfer import climate_cases

SEED = 94


def normalize(s):
    return " ".join(re.findall(r"[a-z0-9]+", s.lower()))


def split(cases, y, seed=SEED):
    # Character similarity is used for blocking only. No learned vocabulary crosses folds.
    claims = [normalize(r[1]) for r in cases]
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5)).fit_transform(claims)
    graph = vec @ vec.T
    graph.data[graph.data < 0.72] = 0
    graph.eliminate_zeros()
    _, group = connected_components(graph, directed=False)
    sources = [{normalize(p["evidence"]) for p in r[3]} for r in cases]
    folds = []
    kf = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    for train, test in kf.split(claims, y, group):
        excluded = set.union(*(sources[i] for i in test))
        retain = np.asarray([i for i in train if not (sources[i] & excluded)])
        assert not set(group[retain]).intersection(group[test])
        assert not set.union(*(sources[i] for i in retain)) & excluded
        assert not {claims[i] for i in retain}.intersection(claims[i] for i in test)
        assert len(np.unique(y[retain])) == 3
        folds.append((retain, test))
    return group, folds


def bootstrap(y, group, pred, reference):
    """Paired percentile interval for out-of-fold macro F1 differences."""

    def contributions(yp):
        cm = np.zeros((group.max() + 1, 3, 3), dtype=int)
        np.add.at(cm, (group, y, yp.argmax(1)), 1)
        return cm

    def macro(c):
        return np.mean(2 * c.diagonal() / (c.sum(1) + c.sum(0)))

    a, b = map(contributions, (pred, reference))
    rng = np.random.default_rng(SEED)
    d = []
    for _ in range(2000):
        count = np.bincount(rng.integers(0, len(a), len(a)), minlength=len(a))
        d.append(
            macro((count @ a.reshape(-1, 9)).reshape(3, 3))
            - macro((count @ b.reshape(-1, 9)).reshape(3, 3))
        )
    return np.percentile(d, [2.5, 97.5]).tolist()


def classifier():
    return make_pipeline(
        StandardScaler(),
        LogisticRegression(C=0.2, class_weight="balanced", max_iter=1000),
    )


def stability(cases, y, features, reference):
    """Repeat blocking, training and scoring. Preserve all runs, including the primary seed."""
    results = []
    for seed in range(SEED, SEED + 10):
        _group, folds = split(cases, y, seed)
        held = np.full(len(y), -1)
        predictions = {}
        for key, cols in (
            ("compact", slice(0, 9)),
            ("nli", slice(9, 18)),
            ("both", slice(None)),
        ):
            x = features[:, cols]
            p = np.zeros((len(y), 3))
            for k, (train, test) in enumerate(folds):
                held[test] = k
                model = classifier().fit(x[train], y[train])
                p[test] = model.predict_proba(x[test])
            assert np.allclose(p.sum(1), 1) and (held >= 0).all()
            predictions[key] = {
                "macro": scores(y, p)["macro"],
                "labels": p.argmax(1).tolist(),
            }
            if key == "both" and seed == SEED:
                assert np.allclose(reference, p)
        results.append(
            {
                "seed": seed,
                "held": held.tolist(),
                "train": [len(t) for t, _ in folds],
                "models": predictions,
            }
        )
        print(
            seed, {k: round(v["macro"], 4) for k, v in predictions.items()}, flush=True
        )
    return results


def run():
    data = np.load(CACHE / "climate-features.npz")
    rows = climate_cases()
    cases = [r for r in rows if r[2] in (0, 1, 2)]
    assert np.array_equal([r[0] for r in cases], data["ids"])
    y = data["y"]
    assert np.array_equal([r[2] for r in cases], y)
    group, folds = split(cases, y)
    features = data["pooled"]
    assert features.shape == (len(cases), 18)
    text = np.array([r[1] for r in cases])
    probs = {key: np.zeros((len(y), 3)) for key in ["text", "adapted"]}
    probs.update(frozen=data["combined"], first=data["nli"])
    held = np.full(len(y), -1)
    summaries = []
    heads = []
    for k, (train, test) in enumerate(folds):
        assert np.all(held[test] == -1)
        held[test] = k
        model = classifier()
        model.fit(features[train], y[train])
        probs["adapted"][test] = model.predict_proba(features[test])
        scaler, clf = model.steps[0][1], model.steps[1][1]
        heads.append(
            {
                "mean": scaler.mean_.tolist(),
                "scale": scaler.scale_.tolist(),
                "coef": clf.coef_.tolist(),
                "bias": clf.intercept_.tolist(),
            }
        )
        baseline = make_pipeline(
            TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True),
            LogisticRegression(C=2, class_weight="balanced", max_iter=1000),
        )
        baseline.fit(text[train], y[train])
        probs["text"][test] = baseline.predict_proba(text[test])
        summaries.append(
            {
                "train": len(train),
                "test": len(test),
                "purged": len(y) - len(train) - len(test),
                "macro": {
                    key: scores(y[test], p[test])["macro"] for key, p in probs.items()
                },
            }
        )
        print(k + 1, summaries[-1], flush=True)
    assert np.all(held >= 0)
    report = {
        "n": len(y),
        "groups": int(group.max() + 1),
        "seed": SEED,
        "folds": summaries,
        "heads": heads,
        "repetitions": stability(cases, y, features, probs["adapted"]),
        "metrics": {key: scores(y, p) for key, p in probs.items()},
        "delta_ci": bootstrap(y, group, probs["adapted"], probs["frozen"]),
    }
    # Integer class predictions, no raw climate text or evidence annotations.
    report["audit"] = np.column_stack(
        [held, group, y]
        + [probs[key].argmax(1) for key in ["frozen", "first", "text", "adapted"]]
    ).tolist()
    (OUT / "adaptation.json").write_text(
        json.dumps(report, separators=(",", ":")) + "\n"
    )
    print(
        "OOF",
        {k: round(v["macro"], 5) for k, v in report["metrics"].items()},
        report["delta_ci"],
    )


if __name__ == "__main__":
    run()
