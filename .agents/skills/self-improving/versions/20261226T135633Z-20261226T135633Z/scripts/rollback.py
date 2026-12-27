#!/usr/bin/env python3
"""Restore active skill files from a snapshot after creating a safety copy."""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]
ITEMS = ["SKILL.md", "VERSION", "CHANGELOG.md", "agents", "knowledge", "references", "schemas", "regression", "scripts"]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", required=True)
    args = parser.parse_args()
    snapshot = Path(args.snapshot).resolve()
    if not (snapshot / "snapshot.json").is_file():
        raise SystemExit(f"Not a valid snapshot: {snapshot}")
    subprocess.run(["python", str(ROOT / "scripts" / "create_snapshot.py"), "--reason", "pre-rollback safety snapshot"], check=True)
    for name in ITEMS:
        source = snapshot / name
        target = ROOT / name
        if source.is_dir():
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(source, target)
        elif source.is_file():
            shutil.copy2(source, target)
    subprocess.run(["python", str(ROOT / "scripts" / "validate_system.py")], check=True)
    print(f"Rolled back from {snapshot}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
