"""Make a device-local demo with an optional, unpacked MV3 extension."""

from pathlib import Path
from shutil import copytree
from subprocess import run
from sys import executable
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]


def write_asset(archive, path, name):
    # Normalize permissions and timestamps so checkout times never enter the ZIP.
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(
        info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=4
    )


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
                    write_asset(z, p, "desk/" + p.relative_to(d).as_posix())
        for file in ("README.md", "launch.py", "START-HERE.txt"):
            write_asset(z, ROOT / file, file)
