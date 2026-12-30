"""Fit a small pair verifier and a separate validation-only stacking layer."""

import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import json
import re

import numpy as np
from data import CACHE, OUT
from retrieve import NEG, STOP, terms, words
from sklearn.linear_model import LogisticRegression


def numbers(s):
    return set(re.findall("[0-9]+", s))


def ratio(a, b):
    return len(a & b) / max(1, len(a))


def lexical(q, p):
    title, body = p[:2]
    alltext = title + " " + body
    tq, tp = terms(q), terms(alltext)
    a, b = set(tq), set(tp)
    n, m = numbers(q), numbers(alltext)
    ys = lambda s: {v for v in s if len(v) == 4 and 1000 <= int(v) <= 2100}
    y, z = ys(n), ys(m)
    bi = lambda t: set(zip(t, t[1:]))
    u, v = set(words(q)), set(words(body))
    h = set(terms(title))
    numdiff = bool(n - m)
    return [
        ratio(a, b),
        ratio(b, a),
        ratio(a, set(terms(body))),
        ratio(h, a),
        ratio(a, h),
        ratio(a - h, b),
        len(a - b),
        len(a),
        len(b),
        float(a <= b),
        float(h <= a),
        ratio(bi(tq), bi(tp)),
        ratio(bi(words(q)), bi(words(body))),
        float(bool(u & NEG)),
        float(bool(v & NEG)),
        float(bool(u & NEG) != bool(v & NEG)),
        len(n),
        ratio(n, m),
        float(numdiff),
        float(numdiff and bool(m)),
        float(bool(y - z) and bool(z)),
        float(bool(y & z)),
        len(u - v),
        ratio(u, v),
        float("only" in u),
        float("all" in u),
        float("never" in u),
        float("born" in u),
        float("died" in u),
    ]


def inputs(group):
    d = json.loads((CACHE / f"{group}.json").read_text())
    r = np.load(CACHE / f"{group}-rank.npz")
    ids = r["pairs"]
    qs = d["questions"]
    target = np.array(
        [[y if k in gold else 2 for k in row] for (_, y, gold, _), row in zip(qs, ids)]
    )
    cached = CACHE / f"{group}-lex.npy"
    if not cached.exists():
        np.save(
            cached,
            np.array(
                [
                    [lexical(q[0], d["passages"][k]) for k in row]
                    for q, row in zip(qs, ids)
                ],
                dtype="float32",
            ),
        )
    lx = np.load(cached)
    cross = np.load(CACHE / f"{group}-cross.npy")
    x = np.concatenate([cross, r["features"], lx], axis=2)
    return d, x, target


def fit(x, y, seed):
    import torch
    from torch import nn

    torch.manual_seed(seed)
    net = nn.Sequential(
        nn.Linear(x.shape[1], 80),
        nn.ReLU(),
        nn.Dropout(0.28),
        nn.Linear(80, 32),
        nn.ReLU(),
        nn.Dropout(0.18),
        nn.Linear(32, 3),
    )
    opt = torch.optim.AdamW(net.parameters(), lr=0.0025)
    weight = torch.tensor([1.0, 1.0, 0.42])
    X = torch.from_numpy(x)
    Y = torch.from_numpy(y)
    for epoch in range(10):
        for ix in torch.randperm(len(Y)).split(256):
            opt.zero_grad()
            loss = nn.functional.cross_entropy(net(X[ix]), Y[ix], weight=weight)
            loss.backward()
            opt.step()
    net.eval()
    return net


def pool(logits, vals):
    # One winning passage. Include runner-up and conflicting evidence in the final decision.
    margins = logits[:, :, :2] - logits[:, :, 2:]
    strength = margins.max(2)
    sel = np.argsort(-strength, axis=1, kind="stable")
    i = np.arange(len(sel))
    j = sel[:, 0]
    best = margins[i, j]
    feat = vals[i, j]
    return (
        np.column_stack(
            [best, margins.max(1), strength[i, sel[:, 1]], feat, vals.max(1)]
        ),
        j,
    )


def summary(a):
    return np.asarray(a, dtype="float64").round(8).tolist()


def train():
    import torch
    from torch import nn

    torch.set_num_threads(2)
    d, x, y = inputs("train")
    v, z, _ = inputs("eval")
    n = v["valid"]
    x = x.reshape(-1, x.shape[-1])
    y = y.ravel()
    mu = x.mean(0)
    sd = x.std(0).clip(0.0001)
    standard = lambda u: np.clip((u - mu) / sd, -5, 5)
    train = standard(x)
    data = {
        "mean": summary(mu),
        "scale": summary(sd),
        "nets": [],
        "stop": sorted(STOP),
        "neg": sorted(NEG),
    }
    logits = []
    for seed in (7, 19, 42):
        net = fit(train, y, seed)
        data["nets"].append(
            [
                [summary(m.weight.detach().numpy()), summary(m.bias.detach().numpy())]
                for m in net
                if isinstance(m, nn.Linear)
            ]
        )
        with torch.inference_mode():
            logits.append(net(torch.tensor(standard(z))).numpy())
        print("trained", seed, flush=True)
    vals = z[:, :, 392:394]
    labels = np.array([q[1] for q in v["questions"]])
    # Train on first three retrieved items only. Fourth is held back for source removal.
    features, _ = pool(np.mean(logits, 0)[:, :3], vals[:, :3])
    layer = LogisticRegression(C=2, max_iter=1000).fit(features[:n], labels[:n])
    data.update(coef=summary(layer.coef_), bias=summary(layer.intercept_))
    (OUT / "verifier.json").write_text(
        json.dumps(data, separators=(",", ":"), allow_nan=False)
    )
    np.savez(CACHE / "pred.npz", logits=np.stack(logits), values=vals)
    print("Validation accuracy", layer.score(features[:n], labels[:n]))


if __name__ == "__main__":
    train()
