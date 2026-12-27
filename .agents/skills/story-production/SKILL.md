---
name: story-production
description: "Plan and refine illustrated video stories across topics by turning a brief and reference library into a reference-aware, continuity-safe storyboard and prompt manifest; use before generation or when changing scenes or prompts."
metadata:
  short-description: "Reusable story, reference and storyboard planning"
---

# Story Production Skill V1.1

Use this skill for illustrated storytelling projects where a short or long script must become consistent still images, narration and a production-ready scene manifest. It is topic-neutral: do not carry locations, character names, props, weather or visual rules from one project into another unless the current project explicitly provides them.

## Activation

Load this skill when the task includes story generation, storyboard revision, image prompt creation, visual reference selection, character continuity, environment continuity, prop interaction, scene regeneration or a style match to a supplied video or image set.

Do not start paid image generation merely because this skill is active. Provider rental, GPU creation, external uploads and billing changes remain behind the user's explicit authorization and the project's cost gate.

## Operating contract

1. Establish the brief: topic, audience, language, narration viewpoint, duration, target scene/image count, visual style, output model and hard constraints.
2. Build a Story Bible before drafting scenes: character identity, visible cast, reference roles, environment anchors, prop definitions, season/weather, lighting, palette, camera language and forbidden changes.
3. If a sample video or image set is supplied, extract a style brief from observable evidence. Separate observed facts from inferred preferences. Reuse shot patterns and composition principles, not the sample's exact story or copyrighted frames.
4. Create a scene manifest using the schema in `references/scene-schema.md`. Each scene is one distinct visual event, even when two scenes share a location. A scene may contain one or two `shots` with one shared voice; use a second shot for a meaningful cut, insert or partial-body action rather than forcing every frame to show a full character.
5. Route references by role. Character references establish identity; environment references establish layout; prop references establish shape and use. Select only references for visible subjects and relevant space/props. Do not pass a whole character sheet as a cast list.
6. Generate prompts from the manifest, not from free-form narration alone. Prompts must state shot type, visible subjects, composition, action, physical contact, environment anchors, time/weather/light, selected references and negative constraints.
7. Dry-run every scene before generation. Validate IDs, ordering, language, reference roles, visible subjects, empty-shot behavior, prop contact, continuity handoffs, model/provider, resolution and generated-text policy with `scripts/validate_manifest.py`. For `contact-sheet` mode, validate the 3x4/12-panel plan and deterministic crop map before attaching any panel to a scene.
8. Separate technical readiness from visual acceptance. A valid JSON payload or successful API response is not a quality pass. Review generated pixels for duplicate characters, wrong rooms, wrong material, floating props, missing action, broken spatial continuity and style drift.
9. After a run, record measured results, failures and reusable lessons in the project's self-improving system. Promote only reproducible findings; keep observations and hypotheses labeled.

## Non-negotiable invariants

- Preserve the user's language, narration viewpoint, approved character identity and fixed voice across the project.
- A visible character, object or location must have a clear source: reference asset, Story Bible definition or explicit new design.
- Empty establishing and object-only shots must not inherit a default protagonist or body/hand instructions.
- One scene contains one primary event. Do not hide a montage, time jump or multiple unrelated actions inside one still.
- Every interaction shot names the actor, object, contact point and resulting state. Do not imply that an object is held if the hand/object relationship is not specified.
- Environment continuity is explicit across cuts: doors, windows, furniture, landmarks, weather, light direction and structural materials cannot change silently.
- Do not add text, captions, logos or UI overlays to the generated still unless the current project explicitly requires it; reserve subtitles and day cards for post-production.
- Never use a face-recognition result as the only character-consistency gate. Review identity traits, silhouette, outfit and scene context together.
- Keep model, provider, resolution, reference budget and concurrency pinned until a measured change is approved.
- Codex ImageGen is the default local image provider for the contact-sheet workflow. Vast.ai/FLUX is not used by this workflow unless the user explicitly changes the provider.
- A contact sheet is an intermediate transport asset only: each panel is cropped, checksummed and mapped to exactly one shot before upload/attachment.
- Preserve narration words by default. If the final runtime is too long, use the fixed voice's fast speed or a bounded playback-rate policy before deleting script content.

## Required artifacts

For a new or substantially revised topic, leave these local artifacts:

- Story Bible and reference-role map.
- Scene manifest with one row/object per scene.
- Prompt build output and checksum.
- Offline dry-run report with warnings separated from failures.
- Quality review report when images exist.
- Run record and any reusable lesson; do not store credentials or private media in the skill store.

## Versioning and rollback

Keep the skill version and changelog with the folder. Make focused changes, preserve prior versions and record why a rule changed. Before mutating the shared self-improving knowledge store, run its snapshot command. Roll back explicitly through that system rather than deleting history.

## Supporting references

- Read `references/scene-schema.md` when creating or validating a scene manifest.
- Read `references/workflow.md` when starting a new topic or changing the production pipeline.
- Read `references/quality-gates.md` before a dry run, regeneration or live generation.
- Use the repository `self-improving` skill for evidence, run records, lessons, snapshots and regression history.
