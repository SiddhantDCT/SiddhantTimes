"""Assemble deterministic browser assets. Uses the official ORT distribution."""

import hashlib
import shutil
import tarfile
import urllib.request
from pathlib import Path

from data import FILES, fetch
from export import ROOT, deploy_encoder


def document_reader(dist):
    """Extract just the text reader and worker from the pinned PDF.js package."""
    FILES["pdfjs.tgz"] = (
        "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz",
        "7461aefcd27c4ef0dd76f9ca5760f09466eb6b3f934432670c12132e7b3d6faa",
    )
    with tarfile.open(fetch("pdfjs.tgz"), mode="r:gz") as archive:
        for name in ["pdf.min.mjs", "pdf.worker.min.mjs"]:
            (dist / name).write_bytes(
                archive.extractfile("package/build/" + name).read()
            )


def prepare():
    deploy_encoder()
    dist = ROOT / "web/runtime"
    document_reader(dist)
    data = fetch("nli.onnx").read_bytes()
    for i in range(5):
        (dist / f"nli-{i}.bin").write_bytes(data[i * 17000000 : (i + 1) * 17000000])
    shutil.copyfile(fetch("nli.json"), dist / "bpe.json")
    files = [
        "ort.wasm.min.js",
        "ort-wasm-simd-threaded.wasm",
        "ort-wasm-simd-threaded.mjs",
    ]
    tarball = "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0.tgz"
    if any(not (dist / key).exists() for key in files):
        with (
            urllib.request.urlopen(tarball, timeout=90) as src,
            tarfile.open(fileobj=src, mode="r|gz") as tar,
        ):
            for item in tar:
                if item.name in ["package/dist/" + f for f in files]:
                    (dist / Path(item.name).name).write_bytes(
                        tar.extractfile(item).read()
                    )
    for line in (ROOT / "research/runtime.sha256").read_text().splitlines():
        sha, name = line.split()
        if hashlib.sha256((dist / name).read_bytes()).hexdigest() != sha:
            raise ValueError("Unexpected contents for " + name)


if __name__ == "__main__":
    prepare()
