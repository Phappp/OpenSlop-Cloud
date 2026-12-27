# Scene manifest schema

The manifest is the contract between story planning, reference routing, prompt building and review. JSON or JSONL is preferred because it preserves arrays and nested continuity data.

## Top-level object

```json
{
  "project": "short-stable-project-id",
  "title": "Human-readable title",
  "language": "vi",
  "narration_viewpoint": "second_person",
  "duration_target_minutes": [10, 15],
  "image_provider": "codex",
  "image_model": "Codex ImageGen",
  "generation": {
    "mode": "contact-sheet",
    "panels_per_sheet": 12,
    "sheet_grid": [3, 4],
    "crop_after_generation": true
  },
  "voice_policy": {
    "language": "vi",
    "voice_id": "approved-fixed-voice",
    "speed_policy": "preserve_words_then_speed_up",
    "max_playback_rate": 1.25
  },
  "allow_generated_text": false,
  "scenes": []
}
```

## Multi-shot scene extension

The legacy scene fields remain valid for one-image scenes. A scene may instead
declare `shots` when one narration beat needs two distinct visuals. The voice
belongs to the scene, not to each shot, so it is generated once and spans the
shot sequence.

`crop_mode` selects a genuinely different composition rather than a zoom of
one frame: `full_body`, `medium`, `three_quarter`, `close_up`, `hand_only`,
`object_insert`, `pov` or `environment_only`.

```json
{
  "scene_id": "D01-S04",
  "order": 4,
  "narration": "Bạn đặt bao gạo cạnh giường rồi kiểm tra khóa cửa.",
  "voice": {"voice_id": "approved-fixed-voice", "speed": "fast"},
  "visual": "The scene moves from the rice sack to the locked door.",
  "shot_type": "prop_interaction",
  "shots": [
    {
      "shot_id": "D01-S04-A",
      "shot_type": "prop_interaction",
      "visual": "A hand lowers the rice sack beside the bed.",
      "crop_mode": "hand_only",
      "visible_subjects": ["protagonist_hand", "rice-sack"],
      "references": [{"asset_id": "rice-sack", "role": "prop", "priority": 1}],
      "environment_anchor": "watchtower-interior-a",
      "props": ["rice-sack", "bed"],
      "action": "the hand releases the sack; it rests upright on the plank floor",
      "contact": ["protagonist_hand -> rice-sack: grip then release"],
      "weather": "wind-driven snow outside",
      "lighting": "cold window light with a weak amber lantern",
      "continuity": {"from_previous": "same room", "to_next": "door is on the back wall", "intentional_change": null},
      "negative": ["full body", "duplicate character", "floating sack", "text"]
    },
    {
      "shot_id": "D01-S04-B",
      "shot_type": "object_insert",
      "visual": "Close detail of the old latch turning shut.",
      "crop_mode": "object_insert",
      "visible_subjects": ["protagonist_hand", "door-latch"],
      "references": [{"asset_id": "watchtower-interior", "role": "environment", "priority": 1}],
      "environment_anchor": "watchtower-interior-a",
      "props": ["door-latch"],
      "action": "fingers turn the latch until it clicks",
      "contact": ["protagonist_hand -> door-latch: turn"],
      "weather": "wind-driven snow outside",
      "lighting": "same cold window light",
      "continuity": {"from_previous": "rice sack remains beside bed", "to_next": "locked room", "intentional_change": null},
      "negative": ["full body", "second hand", "duplicate latch", "text"]
    }
  ]
}
```

## Scene object

```json
{
  "scene_id": "D01-S01",
  "order": 1,
  "day": 1,
  "narration": "Một câu hoặc đoạn ngắn cho đúng ngôn ngữ của project.",
  "visual": "Một diễn biến nhìn thấy được, không phải tóm tắt cả cảnh.",
  "shot_type": "establishing",
  "visible_subjects": ["protagonist", "watchtower"],
  "references": [
    {"asset_id": "nox-front", "role": "character", "priority": 1},
    {"asset_id": "tower-exterior", "role": "environment", "priority": 1}
  ],
  "environment_anchor": "tower-exterior-a",
  "props": ["rice-sack"],
  "action": "protagonist approaches the tower; rice sack remains on the ground",
  "contact": [],
  "weather": "light snowfall",
  "lighting": "cold morning light from screen left",
  "continuity": {
    "from_previous": "first shot; establish exterior",
    "to_next": "tower remains on left; bridge remains downstream",
    "intentional_change": null
  },
  "negative": ["duplicate protagonist", "concrete tower", "floating prop", "generated text"]
}
```

## Allowed shot types

Use one of these values or document a project-specific extension:

- `establishing`: location and spatial relationship first; character may be absent or small.
- `environment`: room, route, weather or landmark layout.
- `prop_insert`: object detail; no character unless the hand/body part is explicitly visible.
- `prop_interaction`: one person uses, carries, repairs, opens, moves or places an object.
- `character_action`: one visible character and one readable action.
- `two_shot`: two visible characters with a clear relationship or exchange.
- `transition`: a deliberate time/weather/location change; must state the handoff.
- `hand_insert`: a partial-body action showing a hand or forearm only.
- `object_insert`: a close object detail; a hand is optional but must be listed.
- `pov`: first-person viewpoint with only the viewer's explicitly listed body part.

## Validation rules

- `scene_id` is unique and ordered; `order` is contiguous.
- `narration`, `visual`, `shot_type`, `visible_subjects`, `references`, `environment_anchor`, `props`, `action`, `weather`, `lighting`, `continuity` and `negative` are present.
- Reference roles are `character`, `environment`, `prop`, `style` or `background`.
- `prop_insert` cannot silently include a protagonist; if a hand is shown, list it in `visible_subjects` and `contact`.
- `prop_interaction` must have at least one prop and one contact entry.
- `two_shot` must have at least two visible subjects.
- The same environment anchor must not change layout without `continuity.intentional_change`.
- `shots`, when present, must contain one or two shot objects and each `shot_id`
  must be unique within the project.
- A scene with multiple shots must have one shared voice object or inherit
  `voice_policy.voice_id`; no shot may silently introduce another narrator.
- A contact-sheet panel must have a deterministic `sheet_id`, `panel_index` and
  crop rectangle in the generated crop manifest before it is attached to OSML.
