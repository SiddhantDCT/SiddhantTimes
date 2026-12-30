"""Read-only integrity checks for the saved checkpoint, using only the standard library."""

from collections import Counter
from pathlib import Path
from math import isclose
import json
import hashlib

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
