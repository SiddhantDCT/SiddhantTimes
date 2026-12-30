"""Make a device-local demo with an optional, unpacked MV3 extension."""

from pathlib import Path
from shutil import copytree
from subprocess import run
from sys import executable
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    run([executable, ROOT / "research/check.py"], check=True)
    out = ROOT / "dist"
    app = out / "desk"
    copytree(ROOT / "web", app, dirs_exist_ok=True)
    copytree(ROOT / "extension", app, dirs_exist_ok=True)
    with ZipFile(out / "SiddhantTimes.zip", "w", ZIP_DEFLATED, compresslevel=4) as z:
        for d in [ROOT / "web", ROOT / "extension"]:
            for p in sorted(d.rglob("*")):
                if p.is_file():
                    z.write(p, "desk/" + p.relative_to(d).as_posix())
        for file in ("README.md", "launch.py", "START-HERE.txt"):
            z.write(ROOT / file, file)
