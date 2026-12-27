# Reusable workflow

## Phase A — Brief and evidence

Record the requested topic, language, viewpoint, duration, target scene count, model and budget boundary. Inspect supplied references or video samples and write a short style brief with timestamps or file paths. Mark each statement as observed, inferred or user-required.

## Phase B — Story Bible

Define the protagonist, supporting cast, outfit states, environment anchors, room geometry, landmark geometry, props, season, weather progression, lighting progression, palette and forbidden changes. Give each asset a stable ID and a role. Keep character, environment and prop references separate.

## Phase C — Scene plan

Write one scene per visible event. A scene may contain one or two shot beats sharing one narration clip. Vary shot scale deliberately: establish the place, show the space, isolate an object, show the character using it, then show the consequence. Add transition scenes for day, weather or location changes. Do not add a protagonist to an object-only shot just to fill the frame. Use partial-body shots when the action is the hand, phone, latch, zipper, dial or tool, and explicitly omit the rest of the body.

## Phase D — Prompt assembly

Build prompts from structured fields in this order:

1. Style brief and aspect ratio.
2. Shot type and composition.
3. Visible subjects and identity constraints.
4. Environment anchor and spatial layout.
5. Prop geometry and physical contact.
6. Action and resulting state.
7. Weather, time and lighting.
8. Reference assets in priority order.
9. Negative constraints and generated-text policy.

Do not let a generic style paragraph reintroduce body proportions, hands, horizon or whole-building instructions into an empty insert.

## Phase E — Offline dry run

Run the manifest validator. Then inspect a compact report with counts by shot type, visible subject, environment anchor, prop and reference. For contact-sheet mode, create a deterministic 12-panel sheet plan and crop map; 12 panels in one sheet means 12 distinct prompts, not one montage prompt with ambiguous boundaries. Resolve failures before any paid generation. Warnings may proceed only if they are explicitly accepted and do not violate a fixed user constraint.

## Phase F — Generation and review

Generate in a cost-controlled batch. When the source images already exist locally, assemble 3x4 contact sheets without calling an image model, crop locally, checksum every crop, then attach the mapped panel to the shot. Download locally and review technical success separately from visual quality. Reject or retry only the failed sheet/panel; never recreate completed shots without a reason. Keep one fixed voice per scene and adjust voice speed within the approved bound before shortening narration.

## Phase G — Learning

Record the prompt, selected references, failure symptom, evidence path, fix and regression test. A single surprising image is an observation, not a universal rule. Promote a lesson only after reproducible evidence.
