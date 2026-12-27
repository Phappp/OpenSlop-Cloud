#!/usr/bin/env python3
"""Validate the self-improving skill without external dependencies."""

from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE = ROOT / "knowledge"
LESSONS = KNOWLEDGE / "lessons.jsonl"
INDEX = KNOWLEDGE / "index.json"
VERSION = ROOT / "VERSION"


def fail(errors: list[str], message: str) -> None:
    errors.append(message)


def is_iso(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    errors: list[str] = []
    required = [
        ROOT / "SKILL.md",
        ROOT / "agents" / "openai.yaml",
        ROOT / "CHANGELOG.md",
        VERSION,
        INDEX,
        LESSONS,
        ROOT / "references" / "workflow.md",
        ROOT / "references" / "knowledge-schema.md",
        ROOT / "references" / "quality-rubric.md",
        ROOT / "schemas" / "lesson.schema.json",
        ROOT / "schemas" / "run.schema.json",
        ROOT / "regression" / "cases.json",
    ]
    for path in required:
        if not path.is_file():
            fail(errors, f"missing required file: {path.relative_to(ROOT)}")

    try:
        version = VERSION.read_text(encoding="utf-8").strip()
        if not re.fullmatch(r"\d+\.\d+\.\d+", version):
            fail(errors, "VERSION must be semantic version X.Y.Z")
    except OSError as exc:
        fail(errors, f"cannot read VERSION: {exc}")
        version = ""

    try:
        index = json.loads(INDEX.read_text(encoding="utf-8"))
        if index.get("version") != version:
            fail(errors, "knowledge/index.json version does not match VERSION")
    except (OSError, json.JSONDecodeError) as exc:
        fail(errors, f"invalid knowledge/index.json: {exc}")
        index = {}

    lessons: list[dict] = []
    if LESSONS.is_file():
        for line_number, raw in enumerate(LESSONS.read_text(encoding="utf-8").splitlines(), 1):
            if not raw.strip():
                continue
            try:
                lesson = json.loads(raw)
            except json.JSONDecodeError as exc:
                fail(errors, f"lessons.jsonl line {line_number} is invalid JSON: {exc}")
                continue
            lessons.append(lesson)
            required_keys = {"id", "title", "summary", "evidenceState", "confidence", "tags", "whenToApply", "evidence", "reproduction", "regressionChecks", "related", "createdAt", "updatedAt"}
            missing = required_keys - lesson.keys()
            if missing:
                fail(errors, f"lesson {lesson.get('id', line_number)} missing keys: {sorted(missing)}")
            if not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,80}", str(lesson.get("id", ""))):
                fail(errors, f"invalid lesson id at line {line_number}")
            if lesson.get("evidenceState") not in {"verified", "observed", "hypothesis", "superseded", "retired"}:
                fail(errors, f"invalid evidenceState for lesson {lesson.get('id')}")
            confidence = lesson.get("confidence")
            if not isinstance(confidence, (float, int)) or not 0 <= confidence <= 1:
                fail(errors, f"invalid confidence for lesson {lesson.get('id')}")
            if lesson.get("evidenceState") == "verified":
                for field in ("evidence", "reproduction", "regressionChecks"):
                    if not lesson.get(field):
                        fail(errors, f"verified lesson {lesson.get('id')} has no {field}")
            for field in ("createdAt", "updatedAt"):
                if not is_iso(lesson.get(field)):
                    fail(errors, f"invalid timestamp {field} for lesson {lesson.get('id')}")
            for item in lesson.get("evidence", []):
                path = item.get("path", "")
                if item.get("type") == "repo" and path and not (ROOT.parents[2] / path).exists():
                    fail(errors, f"lesson {lesson.get('id')} references missing repo path: {path}")

    ids = [lesson.get("id") for lesson in lessons]
    if len(ids) != len(set(ids)):
        fail(errors, "lesson IDs must be unique")
    if index.get("lessonCount") != len(lessons):
        fail(errors, f"index lessonCount={index.get('lessonCount')} but store has {len(lessons)} lessons")
    for profile in index.get("profiles", []):
        if not (ROOT / profile).is_file():
            fail(errors, f"index references missing profile: {profile}")

    # Guard the most important current creative constraint against accidental drift.
    character_doc = ROOT.parents[2] / "docs" / "characters" / "nox-v1.md"
    if character_doc.is_file():
        content = character_doc.read_text(encoding="utf-8").lower()
        for phrase in ("short, slightly messy black hair", "any hat or headwear", "scarf", "bag"):
            if phrase not in content:
                fail(errors, f"Nox constraint missing from docs/characters/nox-v1.md: {phrase}")

    # Do not allow obvious secrets in the skill store.
    secret_pattern = re.compile(r"(?:sk-[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|api[_-]?key\s*[:=]|bearer\s+[A-Za-z0-9._-]{20,})", re.IGNORECASE)
    for path in [ROOT / "SKILL.md", LESSONS, KNOWLEDGE / "project-context.md"]:
        if path.is_file() and secret_pattern.search(path.read_text(encoding="utf-8")):
            fail(errors, f"possible secret pattern in {path.relative_to(ROOT)}")

    if errors:
        print("Self-improving skill validation: FAIL")
        for error in errors:
            print(f"- {error}")
        return 1

    print(f"Self-improving skill validation: PASS ({len(lessons)} lessons, version {version})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
