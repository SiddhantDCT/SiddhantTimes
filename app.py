"""Loopback API for reproducible, raw FEVER-archive inference."""

import json
import sys
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from scipy.special import softmax

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "research"))
from data import CACHE, LABELS, OUT
from reader import Reader
from retrieve import unit


class Query(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    claim: str = Field(min_length=1, max_length=420)
    exclude: list[int] = Field(default_factory=list, max_length=32)


class Archive:
    def __init__(self):
        for file in ["dense.onnx", "dense.json", "nli.onnx", "nli.json"]:
            if not (CACHE / file).is_file():
                raise RuntimeError(
                    "Missing verified model assets. Run python research/runtime.py"
                )
        self.model = Reader()
        self.w = np.array(json.loads((OUT / "ranker.json").read_text()))
        self.vectors = unit(
            np.fromfile(OUT / "index.bin", dtype=np.int8)
            .reshape(len(self.model.docs), 384)
            .astype("float32")
        )
        self.gate = threading.Lock()

    def verify(self, query):
        q = query.claim
        if any(i < 0 or i >= len(self.vectors) for i in query.exclude):
            raise HTTPException(422, "Unknown archive passage")
        lexical = self.model.index.score([q])[0]
        dense = self.vectors @ self.model.encoder.encode([q])[0]
        score = 0.48 * lexical + 0.52 * dense
        score[query.exclude] = -np.inf
        ids = np.argsort(-score, kind="stable")[:3]
        if score[ids[0]] < 0.18:
            return dict(prediction=None, reason="No close passage", passages=[])
        paragraphs = [self.model.docs[i] for i in ids]
        values = np.stack([lexical[ids], dense[ids]], -1)
        res = self.model.compare([q], [paragraphs], values[None])
        margins = res["logits"][0, :, :2] - res["logits"][0, :, 2:]
        ranks = (
            np.column_stack([res["features"][0, :, 384:], margins, margins.max(1)])
            @ self.w
        )
        probs = res["combined"][0]
        return dict(
            prediction=LABELS[probs.argmax()],
            scores=dict(zip(LABELS, probs.tolist())),
            citation_id=int(ids[ranks.argmax()]),
            model_lead_id=int(ids[res["lead"][0]]),
            passages=[
                dict(
                    id=int(ids[k]),
                    title=paragraphs[k][0],
                    text=paragraphs[k][1],
                    sentence=paragraphs[k][2],
                    bm25=float(values[k, 0]),
                    cosine=float(values[k, 1]),
                    rank=float(ranks[k]),
                    stance=dict(zip(LABELS, softmax(res["second"][0, k]).tolist())),
                )
                for k in np.argsort(-ranks)
            ],
        )


@asynccontextmanager
async def lifespan(app):
    app.state.reader = Archive()
    yield
    del app.state.reader


app = FastAPI(
    title="Siddhant Times · Research API",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)


@app.middleware("http")
async def security(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "passages": len(app.state.reader.vectors),
        "scope": "FEVER archive",
    }


@app.post(
    "/api/verify",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": Query.model_json_schema()}},
        }
    },
)
async def verify(request: Request):
    """Top three archive passages with raw model scores. Exclude IDs to repeat a search."""
    if (
        request.headers.get("content-type", "").split(";")[0].strip().lower()
        != "application/json"
    ):
        raise HTTPException(415, "Expected application/json")
    if request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        raise HTTPException(403, "Cross-origin request denied")
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > 8192:
            raise HTTPException(413, "Input too large")
        body.extend(part)
    try:
        query = Query.model_validate_json(bytes(body))
    except ValidationError:
        raise HTTPException(
            422, "Send a claim of 1–420 characters with up to 32 excluded passage IDs"
        ) from None
    from starlette.concurrency import run_in_threadpool

    reader = app.state.reader
    if not reader.gate.acquire(blocking=False):
        raise HTTPException(429, "Busy, retry shortly", headers={"Retry-After": "2"})

    def infer():
        try:
            return reader.verify(query)
        finally:
            reader.gate.release()

    return await run_in_threadpool(infer)


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="desk")
