#!/usr/bin/env python3
"""Select relevant lessons using deterministic token scoring."""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / "knowledge" / "lessons.jsonl"


def tokens(value: str) -> set[str]:
    return {token for token in re.findall(r"[a-z0-9][a-z0-9-]+", value.lower()) if len(token) > 2}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--query", required=True)
    parser.add_argument("--limit", type=int, default=8)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    query_tokens = tokens(args.query)
    ranked: list[tuple[int, dict]] = []
    for raw in STORE.read_text(encoding="utf-8").splitlines():
        if not raw.strip():
            continue
        lesson = json.loads(raw)
        searchable = " ".join([
            lesson.get("title", ""),
            lesson.get("summary", ""),
            " ".join(lesson.get("tags", [])),
            " ".join(lesson.get("whenToApply", [])),
        ])
        overlap = len(query_tokens & tokens(searchable))
        if overlap:
            ranked.append((overlap, lesson))
    ranked.sort(key=lambda item: (-item[0], item[1]["id"]))
    selected = [lesson for _, lesson in ranked[: max(args.limit, 0)]]
    if args.json:
        print(json.dumps(selected, ensure_ascii=False, indent=2))
    else:
        if not selected:
            print("No matching lessons.")
        for lesson in selected:
            print(f"- {lesson['id']} [{lesson['evidenceState']}] {lesson['title']}")
            print(f"  {lesson['summary']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
