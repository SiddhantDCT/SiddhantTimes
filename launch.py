"""Start a loopback-only copy of the packaged desk, without pip or internet access."""

import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    folder = root / ("desk" if (root / "desk").exists() else "web")
    if not (folder / "runtime/minilm.onnx").exists():
        raise SystemExit(
            "Run python research/runtime.py first or use the complete offline zip."
        )
    SimpleHTTPRequestHandler.extensions_map.update(
        {".mjs": "text/javascript", ".wasm": "application/wasm"}
    )
    with ThreadingHTTPServer(
        ("127.0.0.1", 8096), partial(SimpleHTTPRequestHandler, directory=str(folder))
    ) as server:
        url = "http://127.0.0.1:8096/"
        print("The Siddhant Times is open at", url, "· Ctrl+C to stop")
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
