"""MiniLM inference using the same quantized weights as the web client."""

import json
import time

import numpy as np
import onnxruntime as ort
from data import CACHE, fetch
from tokenizers import Tokenizer


class Encoder:
    def __init__(self):
        opt = ort.SessionOptions()
        opt.intra_op_num_threads = 2
        opt.inter_op_num_threads = 1
        self.model = ort.InferenceSession(
            str(fetch("dense.onnx")), opt, providers=["CPUExecutionProvider"]
        )
        self.t = Tokenizer.from_file(str(fetch("dense.json")))
        self.t.no_padding()
        self.t.enable_truncation(max_length=128)

    def encode(self, values):
        encoded = self.t.encode_batch(values)
        result = np.empty((len(values), 384), dtype="float32")
        keys = sorted(range(len(encoded)), key=lambda j: len(encoded[j].ids))
        for k in range(0, len(keys), 32):
            sel = keys[k : k + 32]
            m = len(encoded[sel[-1]].ids)
            ids = np.zeros((len(sel), m), dtype="int64")
            for r, j in enumerate(sel):
                ids[r, : len(encoded[j].ids)] = encoded[j].ids
            mask = (ids > 0).astype("int64")
            x = self.model.run(
                None,
                {
                    "input_ids": ids,
                    "attention_mask": mask,
                    "token_type_ids": np.zeros_like(ids),
                },
            )[0]
            z = (x * mask[:, :, None]).sum(1)
            result[sel] = z / np.maximum(1e-9, np.linalg.norm(z, axis=1, keepdims=True))
            if k % 3200 == 0:
                print(k, len(keys), round(time.monotonic()), flush=True)
        return result


def quantize(x):
    return np.clip(np.rint(x * 127), -127, 127).astype(np.int8)


def passage(p):
    return p[0] + ". " + p[1]


if __name__ == "__main__":
    enc = Encoder()
    for group in ["train", "eval"]:
        d = json.loads((CACHE / (group + ".json")).read_text())
        for name, values in [
            ("docs", list(map(passage, d["passages"]))),
            ("claims", [q[0] for q in d["questions"]]),
        ]:
            print(group, name, flush=True)
            np.save(CACHE / f"{group}-{name}.npy", enc.encode(values))
