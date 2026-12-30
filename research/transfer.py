"""Zero-shot transfer on the supplied five-passage CLIMATE-FEVER candidate sets."""

import json

import duckdb
import numpy as np
from data import FILES, OUT, fetch
from evaluate import scores
from reader import Reader

FILES["climate.parquet"] = (
    "https://huggingface.co/datasets/tdiggelm/climate_fever/resolve/ae61ccb9320a78109a246414139ff3a2bd677b8b/data/test-00000-of-00001.parquet",
    "35a53b07a01714a097ee65acfd19b51cf0d5d03554add81970fa8116554951b0",
)
if __name__ == "__main__":
    cases = duckdb.read_parquet(str(fetch("climate.parquet"))).fetchall()
    examples = [r for r in cases if r[2] in (0, 1, 2)]
    queries = [r[1] for r in examples]
    docs = [[(e["article"], e["evidence"]) for e in r[3]] for r in examples]
    assert all(len(row) == 5 for row in docs)
    outputs = Reader().supplied(queries, docs)
    y = np.array([r[2] for r in examples])
    stats = {k: scores(y, outputs[k]) for k in ("nli", "compact", "combined")}
    stats.update(n=len(y), counts=np.bincount(y).tolist(), excluded=len(cases) - len(y))
    (OUT / "transfer.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(len(y), stats["combined"]["macro"])
