"""Compare review queues on the same frozen predictions and human-review budgets."""

import json
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "web/data"


def top(p):
    return p.index(max(p))


def priority(row, policy):
    score = max(row[8])
    if policy == "confidence":
        return (score, row[0])
    if policy == "agreement":
        return (top(row[8]) == top(row[5]), score, row[0])
    if policy == "stability":
        return (top(row[8]) == row[9], score, row[0])
    raise ValueError("Unknown policy")


def compare(rows, citations):
    failures = {}
    for a, ranked in zip(rows, citations, strict=True):
        wrong = top(a[8]) != a[2]
        failures[a[0]] = (wrong, wrong or (a[2] != 2 and ranked[0] not in a[3]))
    assert len(failures) == len(rows)
    total = sum(x for x, _ in failures.values())
    joint = sum(y for _, y in failures.values())
    policies = {}
    for policy in ("confidence", "agreement", "stability"):
        ordered = sorted(rows, key=lambda r: priority(r, policy), reverse=True)
        errors = misses = 0
        area = joint_area = 0.0
        points = []
        for i, row in enumerate(ordered, 1):
            error, miss = failures[row[0]]
            errors += error
            misses += miss
            area += errors / i
            joint_area += misses / i
            if i * 100 % len(rows) == 0:
                points.append(dict(retained=i, errors=errors, joint_errors=misses))
        policies[policy] = dict(
            aurc=area / len(rows), joint_aurc=joint_area / len(rows), curve=points
        )
    return dict(n=len(rows), errors=total, joint_errors=joint, policies=policies)


def experiment():
    def read(key):
        return json.loads((OUT / (key + ".json")).read_text())

    return compare(read("audit"), read("citations"))


if __name__ == "__main__":
    report = experiment()
    (OUT / "review.json").write_text(json.dumps(report, separators=(",", ":")) + "\n")
    for k, v in report["policies"].items():
        print(k, v["aurc"], v["joint_aurc"], v["curve"][74])
