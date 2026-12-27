---
name: self-improving
description: Maintain an evidence-backed, versioned project knowledge base that agents read before work and update after verified results.
metadata:
  short-description: Evidence-backed continuous improvement for OpenSlop
---

# Self-Improving Skill System V1.0

Use this skill for OpenSlop work that can benefit from prior failures, fixes,
quality measurements, workflow decisions, or reusable production knowledge.
It is a coordination and evidence system; it does not replace a domain skill
such as Vast.ai, audio, video, or image generation.

## Required lifecycle

Before changing anything:

1. Read `knowledge/index.json` and the relevant entries in
   `knowledge/lessons.jsonl`.
2. Read `references/quality-rubric.md` and the domain reference linked by the
   selected lessons.
3. Run `python scripts/validate_system.py` from this skill directory.
4. Start a run record with `python scripts/start_run.py --task "..." --query "..."`.
5. Treat `verified` lessons as constraints and `observed` or `hypothesis`
   lessons as leads that still need evidence.

During work:

- Preserve existing working behavior unless the task explicitly authorizes a
  change.
- Capture commands, test results, artifacts, and failures in the run record.
- Do not promote a guess, a user report, or a single unrepeatable result to
  `verified` knowledge.
- For high-risk changes (billing, destructive cleanup, credentials, migrations,
  model/provider defaults), stop at the approval boundary defined by the user.

After work:

1. Compare the result with the baseline and score it with
   `references/quality-rubric.md`.
2. Run the relevant regression checks and `python scripts/validate_system.py`.
3. Finish the run with `python scripts/finish_run.py` and include evidence
   paths, unresolved issues, and actual measurements.
4. Add only reusable knowledge with `python scripts/record_lesson.py`.
   The script creates a pre-change snapshot before appending a lesson.
5. Update the changelog. Keep the version unchanged for a correction; bump the
   patch version for a verified lesson or rule change, and the minor version
   for a schema/workflow change.

## Evidence states

- `verified`: reproducible evidence exists in the repository or an explicitly
  recorded live artifact, with a regression check where practical.
- `observed`: reported or seen once, useful for routing but not a guarantee.
- `hypothesis`: plausible explanation not yet tested.
- `superseded`: replaced by a newer verified entry; retain the history.
- `retired`: no longer applicable, with a reason recorded.

Never silently convert `observed` or `hypothesis` to `verified`. A lesson may
be promoted only when its evidence, reproduction steps, and regression check
are recorded. If evidence conflicts, keep both records and mark the conflict;
do not average or invent a conclusion.

## Knowledge routing

- General workflow and safety: `references/workflow.md`.
- Lesson and run schemas: `references/knowledge-schema.md`.
- Quality scoring and promotion: `references/quality-rubric.md`.
- Reusable story context: `knowledge/project-context.md` and
  `knowledge/profiles/`.

Use `python scripts/select_lessons.py --query "..."` to select relevant
lessons instead of loading the whole history. Keep task-specific details in a
run record; keep only reusable rules in the lesson store.

## Versioning, backup, and rollback

The active store is append-only at the lesson level. Before any knowledge
mutation, create a snapshot under `versions/`:

```powershell
python scripts/create_snapshot.py --reason "short reason"
```

Rollback is explicit and creates a safety snapshot first:

```powershell
python scripts/rollback.py --snapshot versions/<snapshot-directory>
```

Do not delete old lessons. Mark them `superseded` or `retired` and link the
replacement. Never store API keys, access codes, private audio, or other
secrets in the skill store.

## Current project profile

Before FLUX trials load `flux-reference-dry-run`. Check the actual bytes,
slot order and final prompt per scene. Report unresolved environmental
conflicts separately from workflow validation.

For Nox, load `nox-shot-continuity`. Use the original identity sheet for
comparison only. Select one isolated character view per visible shot through
the normal image connector. Never send the entire sheet as the scene cast.
Carry season, weather, terrain, light source and landmark changes across
cuts. Record intentional time jumps and review flagged locations.

For new illustrated stories, load `scene-prompt-visible-subjects` before
drafting. Review each still for visible cast, framing, light and supported
objects. Keep empty shots free of default character descriptions. Treat
offline prompt checks and visual acceptance as separate results.

For the selected storytelling direction, use the approved profile in
`knowledge/profiles/watchtower-365-days.md`. It preserves the user's Nox
identity constraints and treats the story as a new topic, not a copy of any
reference channel.
