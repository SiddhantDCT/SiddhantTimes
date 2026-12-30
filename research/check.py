"""Read-only integrity checks for the saved checkpoint, using only the standard library."""

import hashlib
import json
from collections import Counter
from math import isclose
from pathlib import Path

from review import experiment

web = Path(__file__).resolve().parents[1] / "web"


def read(name):
    return json.loads((web / "data" / (name + ".json")).read_text())


report, audit, passages, head = map(read, ["report", "audit", "passages", "verifier"])
assert len(audit) == report["test"] == len({a[0] for a in audit})
assert Counter(a[2] for a in audit) == {0: 2000, 1: 2000, 2: 2000}
assert (
    len(passages)
    == report["passages"]
    == (web / "data/index.bin").stat().st_size // 384
)
assert len(head["nets"]) == 3 and len(head["deep"]["coef"][0]) == 18
for name, i in [("system", 4), ("deep", 7)]:
    matrix = [[0] * 3 for _ in range(3)]
    hits = joint = removed = flips = 0
    for row in audit:
        assert len(row) == 10
        _, _, y, gold = row[:4]
        lead, p, alt = row[i : i + 3]
        assert 0 <= lead < len(passages) and all(0 <= j < len(passages) for j in gold)
        assert len(p) == 3 and all(0 <= v <= 1 for v in p) and abs(sum(p) - 1) < 0.00002
        best = p.index(max(p))
        matrix[y][best] += 1
        hits += lead in gold
        joint += best == y and (y == 2 or lead in gold)
        removed += alt == y
        flips += best != alt
    assert matrix == report[name]["confusion"], (name, matrix)
    metrics = report if name == "system" else report["deep"]
    assert isclose(hits / 4000, metrics["lead_recall"])
    assert isclose(joint / len(audit), metrics["joint"])
    assert isclose(
        removed / len(audit),
        (
            metrics["removal"]["accuracy"]
            if name == "system"
            else metrics["removal_accuracy"]
        ),
    )
    assert isclose(
        flips / len(audit),
        metrics["removal"]["flips"] if name == "system" else metrics["flips"],
    )
    print(name, matrix)
for row in (web.parent / "research" / "checkpoint.sha256").read_text().splitlines():
    sha, name = row.split()
    assert hashlib.sha256((web / name).read_bytes()).hexdigest() == sha, name
print("Checkpoint verified")

# Recompute the new citation claims without fitting or loading a network.
ranked, stats = read("citations"), read("ranking-report")
assert len(read("ranker")) == 42
assert len(ranked) == len(audit)
assert all(
    len(ids) == len(set(ids)) == 3 and all(0 <= i < len(passages) for i in ids)
    for ids in ranked
)
old = [a[7] in a[3] for a in audit]
hits = [ids[0] in a[3] for ids, a in zip(ranked, audit)]
assert stats["rescued"] == sum(b and not a for a, b in zip(old, hits))
assert stats["lost"] == sum(a and not b for a, b in zip(old, hits))
assert isclose(stats["methods"]["reranked"]["recall"], sum(hits) / 4000)
assert isclose(
    stats["top3"],
    sum(bool(set(row).intersection(a[3])) for row, a in zip(ranked, audit)) / 4000,
)
correct = [a[8].index(max(a[8])) == a[2] for a in audit]
joint = sum(ok and (hit or a[2] == 2) for a, ok, hit in zip(audit, correct, hits))
assert isclose(stats["methods"]["reranked"]["joint"], joint / len(audit))
for key in ("deep", "system", "claim_only", "first_pair", "nli_only"):
    m = report[key]
    cm = m["confusion"]
    assert isclose(m["accuracy"], sum(cm[i][i] for i in range(3)) / 6000)
    assert isclose(
        m["macro"],
        sum(2 * cm[i][i] / (sum(cm[i]) + sum(row[i] for row in cm)) for i in range(3))
        / 3,
    )
assert read("triage-report")["test"] == 318
assert len(read("triage")["terms"]) > 500
assert read("transfer")["n"] + read("transfer")["excluded"] == 1535
replay = read("replay")
assert replay["labelAgreement"] == sum(
    r["python"] == r["browser"] for r in replay["rows"]
)
assert replay["citationAgreement"] == sum(
    r["pythonCitation"] == r["browserCitation"] for r in replay["rows"]
)
print("Citation, classification and transfer reports verified")

# Validate every simulated review budget against the archived decisions.

review = read("review")
assert review == experiment()
for policy in review["policies"].values():
    assert len(policy["curve"]) == 100
    last = policy["curve"][-1]
    assert (
        last["errors"] == review["errors"]
        and last["joint_errors"] == review["joint_errors"]
    )
    assert all(
        r["errors"] <= r["joint_errors"] <= r["retained"] for r in policy["curve"]
    )
print("Verified all selective review curves")
