#!/usr/bin/env python3
"""把 extension/ 打包成可分发的 zip 和 xpi（两者内容相同）。"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "extension"
DIST = ROOT / "dist"
DIST.mkdir(exist_ok=True)

manifest = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
base = f"multi-account-container-{version}"

skip_names = {".DS_Store", "Thumbs.db"}
skip_suffixes = {".map", ".log"}

files = []
for path in sorted(SRC.rglob("*")):
    if not path.is_file():
        continue
    if path.name in skip_names or path.suffix in skip_suffixes:
        continue
    files.append(path)

for suffix in ("zip", "xpi"):
    target = DIST / f"{base}.{suffix}"
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for path in files:
            zf.write(path, path.relative_to(SRC).as_posix())
    print(f"built {target} ({target.stat().st_size / 1024:.1f} KiB)")

# 方便临时加载的稳定文件名
stable = DIST / "multi-account-container.xpi"
if stable.exists():
    stable.unlink()
stable.write_bytes((DIST / f"{base}.xpi").read_bytes())
print(f"copied {stable}")
