#!/usr/bin/env python3
"""Finish a run record with explicit outcome and quality evidence."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", required=True)
    parser.add_argument("--status", choices=["completed", "partial", "blocked", "failed"], required=True)
    parser.add_argument("--outcome", required=True)
    parser.add_argument("--quality", default="{}", help="JSON object with 0-5 rubric scores")
    parser.add_argument("--evidence", action="append", default=[])
    parser.add_argument("--change", action="append", default=[])
    parser.add_argument("--unresolved", action="append", default=[])
    parser.add_argument("--new-knowledge", action="append", default=[])
    args = parser.parse_args()
    path = Path(args.run)
    if not path.is_absolute():
        candidates = [Path.cwd() / path, ROOT / path]
        path = next((candidate for candidate in candidates if candidate.is_file()), candidates[-1])
    run = json.loads(path.read_text(encoding="utf-8"))
    run["status"] = args.status
    run["finishedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    run["outcome"] = args.outcome
    run["quality"] = json.loads(args.quality)
    run["changes"] = list(dict.fromkeys([*run.get("changes", []), *args.change]))
    run["evidence"] = list(dict.fromkeys([*run.get("evidence", []), *args.evidence]))
    run["unresolvedIssues"] = list(dict.fromkeys([*run.get("unresolvedIssues", []), *args.unresolved]))
    run["newKnowledgeIds"] = list(dict.fromkeys([*run.get("newKnowledgeIds", []), *args.new_knowledge]))
    path.write_text(json.dumps(run, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index_path = ROOT / "knowledge" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    index["lastRun"] = str(path.relative_to(ROOT)).replace("\\", "/")
    index["updatedAt"] = run["finishedAt"]
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
