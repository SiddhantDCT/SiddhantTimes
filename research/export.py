"""Export the fixed, unlabeled search index and WordPiece vocabulary."""

import json
import shutil

from data import CACHE, OUT, ROOT, fetch


def deploy_encoder():
    runtime = ROOT / "web/runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(fetch("dense.onnx"), runtime / "minilm.onnx")
    vocab = json.loads(fetch("dense.json").read_text())["model"]["vocab"]
    (runtime / "vocab.json").write_text(
        json.dumps(vocab, ensure_ascii=False, separators=(",", ":"))
    )


if __name__ == "__main__":
    import numpy as np
    from embed import quantize

    deploy_encoder()
    passages = json.loads((CACHE / "eval.json").read_text())["passages"]
    (OUT / "passages.json").write_text(
        json.dumps(passages, ensure_ascii=False, separators=(",", ":"))
    )
    quantize(np.load(CACHE / "eval-docs.npy")).tofile(OUT / "index.bin")
