#!/usr/bin/env python3
"""Create a checksum manifest and copy of the active skill state."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT_ITEMS = ["SKILL.md", "VERSION", "CHANGELOG.md", "agents", "knowledge", "references", "schemas", "regression", "scripts"]


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reason", required=True)
    parser.add_argument("--label", default="")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    slug = args.label.strip() or now.strftime("%Y%m%dT%H%M%SZ")
    target = ROOT / "versions" / f"{slug}-{now.strftime('%Y%m%dT%H%M%SZ')}"
    target.mkdir(parents=True, exist_ok=False)
    manifest: dict[str, object] = {
        "createdAt": now.isoformat().replace("+00:00", "Z"),
        "reason": args.reason,
        "sourceVersion": (ROOT / "VERSION").read_text(encoding="utf-8").strip(),
        "files": {},
    }
    for name in SNAPSHOT_ITEMS:
        source = ROOT / name
        if source.is_dir():
            shutil.copytree(source, target / name, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "versions"))
        elif source.is_file():
            shutil.copy2(source, target / name)
        else:
            continue
    for path in target.rglob("*"):
        if path.is_file() and path.name != "snapshot.json":
            manifest["files"][str(path.relative_to(target)).replace("\\", "/")] = digest(path)
    (target / "snapshot.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index_path = ROOT / "knowledge" / "index.json"
    if index_path.is_file():
        index = json.loads(index_path.read_text(encoding="utf-8"))
        index["lastSnapshot"] = str(target.relative_to(ROOT)).replace("\\", "/")
        index["updatedAt"] = manifest["createdAt"]
        index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(target)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
