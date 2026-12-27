#!/usr/bin/env python3
"""Snapshot and append one validated lesson to the JSONL store."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / "knowledge" / "lessons.jsonl"
INDEX = ROOT / "knowledge" / "index.json"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--id", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--summary", required=True)
    parser.add_argument("--evidence-state", choices=["verified", "observed", "hypothesis", "superseded", "retired"], required=True)
    parser.add_argument("--confidence", type=float, required=True)
    parser.add_argument("--tags", default="")
    parser.add_argument("--when-to-apply", action="append", default=[])
    parser.add_argument("--evidence", action="append", default=[], help="JSON object with type/path/note")
    parser.add_argument("--reproduction", action="append", default=[])
    parser.add_argument("--regression-check", action="append", default=[])
    parser.add_argument("--related", action="append", default=[])
    parser.add_argument("--reason", default="append lesson")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,80}", args.id):
        raise SystemExit("--id must be lowercase kebab-case")
    if not 0 <= args.confidence <= 1:
        raise SystemExit("--confidence must be between 0 and 1")
    if args.evidence_state == "verified" and (not args.evidence or not args.reproduction or not args.regression_check):
        raise SystemExit("verified lessons require evidence, reproduction and regression checks")
    existing = [json.loads(line) for line in STORE.read_text(encoding="utf-8").splitlines() if line.strip()]
    if any(item["id"] == args.id for item in existing):
        raise SystemExit(f"lesson already exists: {args.id}; update or supersede it explicitly")
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    lesson = {
        "id": args.id,
        "title": args.title,
        "summary": args.summary,
        "evidenceState": args.evidence_state,
        "confidence": args.confidence,
        "tags": [tag.strip() for tag in args.tags.split(",") if tag.strip()],
        "whenToApply": args.when_to_apply,
        "evidence": [json.loads(item) for item in args.evidence],
        "reproduction": args.reproduction,
        "regressionChecks": args.regression_check,
        "related": args.related,
        "createdAt": now,
        "updatedAt": now,
    }
    subprocess.run(["python", str(ROOT / "scripts" / "create_snapshot.py"), "--reason", args.reason], check=True)
    with STORE.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(lesson, ensure_ascii=False, separators=(",", ":")) + "\n")
    index = json.loads(INDEX.read_text(encoding="utf-8"))
    index["lessonCount"] = len(existing) + 1
    index["updatedAt"] = now
    INDEX.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["python", str(ROOT / "scripts" / "validate_system.py")], check=True)
    print(f"Recorded lesson: {args.id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
