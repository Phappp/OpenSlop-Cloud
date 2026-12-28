# Operating workflow

## 1. Scope and baseline

Create a run record before edits. Record the task, repository state, relevant
lesson IDs, current tests, and constraints. A baseline failure is not a failure
introduced by the current run unless the evidence says so.

## 2. Evidence capture

Prefer repository artifacts, deterministic test output, checksums, logs, and
repeatable measurements. A screenshot or user report is valid evidence that an
issue was observed, but it does not establish a root cause by itself.

Each claim should identify:

- what was observed;
- where the evidence is stored;
- how it can be reproduced;
- what is still unknown.

Never place secrets or raw credentials in a run or lesson. Redact them before
recording command output.

## 3. Change and verification

Make the smallest change that addresses the confirmed cause. Run focused tests
first, then the applicable regression suite, typecheck/lint/build when code is
changed. For external or paid systems, distinguish offline verification from a
live run and record authorization separately.

## 4. Review and learning

Finish every run with:

- outcome: pass, partial, blocked, or failed;
- actual measurements, not estimates presented as results;
- quality score and regression result;
- unresolved risks;
- candidate lessons.

Only reusable rules belong in `lessons.jsonl`. One-off facts remain in the run
record or artifact report. When a new lesson contradicts an old one, mark the
old one `superseded` only after the new evidence is stronger and link both IDs.

## 5. Safe automation boundary

Automatic knowledge updates are limited to low-risk append-only records,
validation, and snapshots. Changes to production defaults, provider choice,
billing policy, destructive cleanup, migrations, or user identity/voice data
require explicit user approval even when a lesson recommends them.
