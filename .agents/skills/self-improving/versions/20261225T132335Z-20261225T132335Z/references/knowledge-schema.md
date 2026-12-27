# Knowledge and run schema

## Lesson

Each line in `knowledge/lessons.jsonl` is one JSON object:

```json
{
  "id": "short-stable-id",
  "title": "Reusable finding",
  "summary": "What to do or avoid.",
  "evidenceState": "verified",
  "confidence": 0.95,
  "tags": ["audio", "regression"],
  "whenToApply": ["narration segments are concatenated"],
  "evidence": [
    {"type": "repo", "path": "relative/path", "note": "what proves it"}
  ],
  "reproduction": ["command or deterministic steps"],
  "regressionChecks": ["python scripts/validate_system.py"],
  "related": [],
  "createdAt": "ISO-8601 UTC",
  "updatedAt": "ISO-8601 UTC"
}
```

Required promotion fields for `verified` are `evidence`, `reproduction`, and
`regressionChecks`. Confidence is a documented judgment, not a substitute for
evidence.

## Run

Run records in `runs/*.json` contain `runId`, `task`, `status`, timestamps,
selected lesson IDs, baseline, changes, evidence, outcome, quality, and
unresolved issues. They are append-by-run artifacts and should not contain
secrets.

## Index

`knowledge/index.json` is a small routing index. It lists the active system
version, lesson count, profile paths, and the last snapshot/run. The validator
checks it against the JSONL store; it is not the source of truth for lesson
content.
