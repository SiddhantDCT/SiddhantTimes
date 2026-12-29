"""Independent cross-encoder challenger. Never train on evaluation claims."""

import numpy as np
import onnxruntime as ort
import json, time
from tokenizers import Tokenizer
from data import CACHE, OUT, fetch, FILES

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
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression


def infer():
    s = ort.SessionOptions()
    s.intra_op_num_threads = 2
    s.inter_op_num_threads = 1
    net = ort.InferenceSession(
        str(fetch("nli.onnx")), s, providers=["CPUExecutionProvider"]
    )
    tok = Tokenizer.from_file(str(fetch("nli.json")))
    tok.no_padding()
    tok.enable_truncation(max_length=128)
    ds = json.loads((CACHE / "eval.json").read_text())
    ids = np.load(CACHE / "eval-rank.npz")["pairs"]
    texts = [
        (ds["passages"][j][0] + ". " + ds["passages"][j][1], q[0])
        for q, row in zip(ds["questions"], ids)
        for j in row
    ]
    out = np.zeros((len(texts), 3))
    enc = tok.encode_batch(texts)
    order = sorted(range(len(enc)), key=lambda i: len(enc[i].ids))
    t = time.time()
    print([i.name for i in net.get_inputs()], flush=True)
    for i in range(0, len(texts), 24):
        batch = order[i : i + 24]
        width = len(enc[batch[-1]].ids)
        x = np.ones((len(batch), width), dtype="int64")
        for k, j in enumerate(batch):
            x[k, : len(enc[j].ids)] = enc[j].ids
        z = net.run(None, dict(input_ids=x, attention_mask=(x != 1).astype("int64")))[0]
        out[batch] = z[:, [1, 0, 2]]
        if i % 1200 == 0:
            print(i, len(texts), width, time.time() - t, flush=True)
    np.save(CACHE / "second.npy", out.reshape(len(ids), 4, 3))


if __name__ == "__main__":
    infer()
