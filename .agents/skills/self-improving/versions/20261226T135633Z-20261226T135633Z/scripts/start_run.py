#!/usr/bin/env python3
"""Create a redacted run record and select relevant prior lessons."""

from __future__ import annotations

import argparse
import json
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--task", required=True)
    parser.add_argument("--query", default="")
    parser.add_argument("--run-id", default="")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    run_id = args.run_id or f"{now.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
    selected: list[str] = []
    if args.query:
        output = subprocess.check_output(["python", str(ROOT / "scripts" / "select_lessons.py"), "--query", args.query, "--json"], text=True)
        selected = [lesson["id"] for lesson in json.loads(output)]
    run = {
        "runId": run_id,
        "task": args.task,
        "status": "started",
        "startedAt": now.isoformat().replace("+00:00", "Z"),
        "finishedAt": None,
        "selectedLessonIds": selected,
        "baseline": {"recordedBy": "start_run.py", "note": "Add actual test and repository state evidence before edits."},
        "changes": [],
        "evidence": [],
        "outcome": None,
        "quality": None,
        "newKnowledgeIds": [],
        "unresolvedIssues": [],
    }
    destination = ROOT / "runs"
    destination.mkdir(exist_ok=True)
    path = destination / f"{run_id}.json"
    path.write_text(json.dumps(run, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index_path = ROOT / "knowledge" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    index["lastRun"] = str(path.relative_to(ROOT)).replace("\\", "/")
    index["updatedAt"] = run["startedAt"]
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
