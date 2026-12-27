# Quality gates

## Offline gates

- Manifest parses and validates.
- Scene IDs are unique, contiguous and in narrative order.
- Every scene has a visual event, narration and shot type.
- Reference roles match visible subjects and props.
- No empty/object-only shot inherits an invisible protagonist.
- Interaction scenes specify object contact and resulting state.
- Environment anchors and continuity handoffs are present.
- Model, resolution, language, voice and generated-text policy are explicit.
- A multi-shot scene has at most two shots, one shared voice, distinct visual events and a deterministic crop mapping.
- A contact-sheet plan has exactly 12 panel slots per full sheet, no duplicate shot IDs and no unassigned panel.
- Partial-body shots explicitly name the visible body part and do not inherit full-body identity instructions.
- Voice speed changes preserve the narration text and stay within the project policy bound.

## Technical gates after generation

- Output count equals accepted scene count.
- Each output has a local checksum and a project/scene mapping.
- No duplicate job or duplicate output ID.
- Download and checksum verification succeed before remote cleanup.
- Technical success rate is reported separately from visual quality pass rate.

## Visual review gates

For every generated still, review at minimum:

- character identity, outfit and visible count;
- background/room geometry and material;
- prop shape, scale, placement and hand contact;
- weather, time and lighting continuity;
- composition and readable action;
- style adherence and prompt adherence;
- accidental text, logo, split panel or duplicate subject.
- Contact-sheet grid leakage, wrong panel crop, repeated panel or crop boundary cutting the subject.

Do not label a scene PASS because the provider returned an image. Store failed images and the reason for review.

## Stop conditions

Stop before paid generation if the manifest is invalid, required references are missing, the model/provider is unverified, the cost estimate exceeds the approved budget or a live preflight is ambiguous. Stop a batch if repeated retries would create a duplicate, exceed budget or compromise data integrity.
