"""Pinned data, disjoint queries and fixed retrieval candidates."""

import hashlib
import http.client
import json
import random
import re
import shutil
import time
import unicodedata
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
CACHE.mkdir(exist_ok=True)
OUT = ROOT / "web" / "data"
OUT.mkdir(exist_ok=True, parents=True)
MODEL = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/"
FEVER = "https://huggingface.co/datasets/copenlu/fever_gold_evidence/resolve/a6b8d891d393e97a4efac791afffb2d7de5e57c6/"
FILES = {
    "dense.onnx": (
        MODEL + "onnx/model_quantized.onnx",
        "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
    ),
    "dense.json": (
        MODEL + "tokenizer.json",
        "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
    ),
    "goldtrain.jsonl": (
        FEVER + "train.jsonl",
        "bfa7b19109af675e5ce914dd96779b6382ca5c8c60d32c38e26f0072dd32f1c1",
    ),
    "goldvalid.jsonl": (
        FEVER + "valid.jsonl",
        "5da0ccc0ccf77f974611de13f8aac6f78c6bba6293912835099eb6029baa85d9",
    ),
    "goldtest.jsonl": (
        FEVER + "test.jsonl",
        "3f4c9a9c6919f9a08af2ad2bcb9cc2be77a656169d93ff69a68fbd750c677b9e",
    ),
}
LABELS = ["SUPPORTS", "REFUTES", "NOT ENOUGH INFO"]


def download(url, path, sha):
    """Publish only a complete, pinned artifact, even after an interrupted fetch."""
    temp = path.with_name(path.name + ".part")
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=90) as src, temp.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            with temp.open("rb") as downloaded:
                checksum = hashlib.file_digest(downloaded, "sha256").hexdigest()
            if checksum != sha:
                raise ValueError("Bad checksum for " + path.name)
            temp.replace(path)
            return
        except (OSError, http.client.HTTPException):
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))
        finally:
            temp.unlink(missing_ok=True)


def fetch(name):
    url, sha = FILES[name]
    path = CACHE / name
    if not path.exists():
        download(url, path, sha)
    elif hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError("Bad checksum for " + name)
    return path


def clean(text):
    for a, b in [
        ("-LRB-", "("),
        ("-RRB-", ")"),
        ("-LSB-", "["),
        ("-RSB-", "]"),
        ("-COLON-", ":"),
        (chr(96) * 2, '"'),
        ("''", '"'),
    ]:
        text = text.replace(a, b)
    text = re.sub(r" +([,.!?:;%)\]]|'s\b)", r"\1", text)
    return unicodedata.normalize("NFC", re.sub(r"([(\[]) +", r"\1", text)).strip()


def key(s):
    return re.sub("[^a-z0-9]", "", s.casefold())


def read(split, blocked, seen):
    docs = {}
    groups = {}
    for row in open(fetch("gold" + split + ".jsonl")):
        a = json.loads(row)
        if len(a["evidence"]) != 1:
            continue
        title, n, s = a["evidence"][0]
        title = clean(title.replace("_", " "))
        text = clean(s)
        if key(title) in blocked or not title or len(text) < 12 or len(text) > 770:
            continue
        claim = clean(a["claim"])
        if key(claim) in seen:
            continue
        k = (title, int(n))
        docs[k] = [title, text, int(n)]
        i = a["original_id"]
        if i not in groups:
            groups[i] = [claim, LABELS.index(a["label"]), set(), i]
        groups[i][2].add(k)
    result = []
    for q, y, ids, i in groups.values():
        if key(q) in seen:
            continue
        seen.add(key(q))
        result.append([q, y, sorted(ids), i])
    return docs, result


def prepare():
    blocked = set()
    seen = set()
    union = {}
    qs = {}
    for split, n in [("test", 2000), ("valid", 1000), ("train", 8000)]:
        docs, rows = read(split, blocked, seen)
        print(split, len(docs), Counter(a[1] for a in rows), flush=True)
        rng = random.Random(94)
        rng.shuffle(rows)
        take = min(n, *Counter(a[1] for a in rows).values())
        selected = sum(([r for r in rows if r[1] == j][:take] for j in range(3)), [])
        rng.shuffle(selected)
        if split == "train":
            needed = {k for q, y, ids, i in selected for k in ids}
            union = {k: v for k, v in docs.items() if k in needed}
        else:
            blocked.update(key(k[0]) for k in docs)
            union.update(docs)
        qs[split] = selected
        if split == "test":
            continue
        group = "train" if split == "train" else "eval"
        ids = {k: j for j, k in enumerate(sorted(union))}
        items = list(qs["train"]) if group == "train" else qs["valid"] + qs["test"]
        result = {
            "passages": [union[k] for k in sorted(union)],
            "questions": [[q, y, [ids[d] for d in keys], i] for q, y, keys, i in items],
            "valid": len(qs["valid"]) if group == "eval" else 0,
        }
        (CACHE / (group + ".json")).write_text(json.dumps(result, ensure_ascii=False))
        print(group, len(ids), len(items), flush=True)


if __name__ == "__main__":
    prepare()

URL = "https://huggingface.co/cross-encoder/nli-MiniLM2-L6-H768/resolve/b95119ce93d3e065de6214e38cd4a97b0f2f2c6d/"
FILES.update(
    {
        "nli.onnx": (
            URL + "onnx/model_quint8_avx2.onnx",
            "44391a5241a62e0083c1a8899a71e69a092b95aea5ba89e14062925468eceac7",
        ),
        "nli.json": (
            URL + "tokenizer.json",
            "82139106e603ee4e1d5bc99d056ccbed5a92bc24848b1b5a7137c26e00d0dbf6",
        ),
    }
)
