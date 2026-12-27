# AI Cinematic Storytelling Engine V2 — Kế hoạch triển khai

Kế hoạch này được tạo sau Phase 0 audit thực tế. Mục tiêu là bổ sung V2 quanh kiến trúc OpenSlop hiện có, giữ legacy là mặc định và chỉ bật V2 theo project/profile sau khi kiểm thử.

## Nguyên tắc triển khai

1. Mỗi phase là một nhóm thay đổi additive, có unit/integration test và bằng chứng chạy.
2. Không sửa đè OSML, snapshot, asset, preset hoặc `.env.local`; V2 tạo revision/artifact riêng.
3. Provider hiện tại được bọc bằng adapter; không fork lại gateway/queue/render.
4. Business logic V2 không import `app/`; Route Handler chỉ parse/auth/orchestrate.
5. Metric thiếu trả `unknown`/`NOT_APPLICABLE`, không PASS giả.
6. `engineMode=legacy` hoặc `v2Enabled=false` luôn đi qua workflow cũ.

## Mapping module V2 vào source thật

| Module logic      | Source tái sử dụng                                           | Module V2 dự kiến                                  | Exit evidence                           |
| ----------------- | ------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------- |
| ProjectAdapter    | `lib/project/serialize.ts`, `saved-project.ts`, `lib/canvas` | `lib/cinematic-v2/project-adapter.ts`              | project legacy → DTO V2 không sửa input |
| Story/beat        | `lib/canvas/scenes.ts`, `spoken-words.ts`, Sloppy script     | `story-planner.ts`, `beat-director.ts`             | fixture beat IDs/order/locks            |
| StyleRegistry     | named assets, `reference-images`, templates                  | `style-registry.ts`                                | revision/reference/rights validation    |
| VoiceDirector/TTS | `lib/providers/tts/*`, `lib/captions`                        | `voice-direction.ts`, alignment adapter            | actual duration + confidence nullable   |
| TimelinePlanner   | `lib/render/resolve.ts`, `scene-builder.ts`, `frames.ts`     | `frame-clock.ts`, `timeline-planner.ts`, validator | no gap/overlap, locks preserved         |
| AssetResolver     | `lib/generation/snapshots.ts`, asset bundle/storage          | `asset-manifest.ts`                                | SHA-256/rights/source records           |
| Animation         | `lib/render/motion-effects.ts`, Remotion                     | `motion-tier.ts`                                   | A0–A2 safe fallback; no I2V by default  |
| AudioMixer        | volume/fade helpers, provider audio                          | `audio-design.ts`, `audio-qc.ts`                   | LUFS/TP/ducking evidence                |
| Subtitle          | `lib/captions`, `remotion/components/captions.tsx`           | `subtitle-export.ts`                               | SRT/VTT validity                        |
| QC                | `local-render.ts` probe + existing error envelope            | `quality-control.ts`                               | `qc_report.json` checks/evidence        |
| Orchestrator      | `lib/api/jobs.ts`, `process-job.ts`, local/Vercel queue      | `job-state.ts`, checkpoint/cache helpers           | idempotency/retry/resume tests          |
| Export            | `AssetBundle`, local storage                                 | `export-manifest.ts`                               | atomic manifest + checksums             |
| UI/API            | existing settings/project/player routes                      | V2 panel/routes later                              | no dead buttons; feature flag visible   |

## Phase gates

### Phase 0 — Audit (DONE)

Deliverables:

- Repo map, legacy workflow, dependencies, data/storage/queue/provider inventory.
- Baseline tests and known failure separation.
- `BASELINE_AND_GAP.md` and this plan.
- Branch checkpoint without migration.

Scoped build passed. Repository-scoped lint still reports one pre-existing React hook rule violation in `app/components/settings/claude-account.tsx`; V2-scoped lint passes. The four pre-existing test failures remain preserved in the report.

### Phase 1 — Foundation (P0)

Deliverables:

- Versioned Zod DTOs: project, story, asset, voice, alignment, timeline, job, QC, export.
- JSON Schema for `timeline.v2` and golden/negative validation fixtures.
- Optional project `engineSettings` with legacy-safe defaults and profile validation.
- Rational frame clock, deterministic cache key, safe atomic artifact manifest helpers.
- Explicit job/stage state machine, idempotency key, retry classification and structured safe log event.
- Unit tests for schema, frame rounding, cache, state transitions, redaction, path safety.

Exit: AC-01, AC-02 (no migration), AC-14/16/23 on offline fixtures; typecheck/test pass except listed baseline failures.

### Phase 2 — Voice + Smart Timeline (P0)

Deliverables:

- Adapt legacy/OmniVoice TTS to `TTSProvider` V2 without changing current voice picker.
- Segment policy, explicit pauses, actual duration, 48 kHz PCM contract, alignment confidence.
- Story beat planner from approved script; no invented events.
- Smart timeline compiler from actual narration duration and available visual elements.
- Hook/pacing/shot variety rules with component evidence, not viral claims.
- Preview output using same timeline compiler; V2 flag off uses legacy layout.

Exit: AC-03/04/05/08/09/21 on synthetic and licensed fixture; human listening still required for new voice/locale.

### Phase 3 — Audio, subtitles, render, export (P0/P1)

Deliverables:

- Narration/music/ambience/SFX track model and bounded ducking.
- Two-pass loudnorm/limiter wrapper, post-encode ebur128/true peak measurement.
- SRT/VTT/ASS sidecars from approved transcript/timestamps; burn-in opt-in.
- Hardened FFmpeg/Remotion probe: exact dimensions/fps/duration/audio, safe paths, atomic `.partial` output.
- QC report + export manifest + checksums + thumbnail/metadata sidecars.
- CRF A/B report against the same baseline media; no automatic quality regression.

Exit: AC-10/11/12/13/20 with real local render or clearly marked blocker if Remotion/browser/ffmpeg unavailable.

### Phase 4 — Character consistency + hybrid motion (P1)

Deliverables:

- Style/character/prop/environment revisions referencing existing assets.
- A0 still, A1 camera, A2 layer/ambient contracts; A3/A4 only if verified provider/license/budget.
- Per-shot visual validation and max-two regeneration/fallback policy.

Exit: AC-06/07/17 plus human review; CPU Lite never invokes I2V/GPU-only.

### Phase 5 — OmniVoice + localization (P2)

Deliverables:

- Capability discovery and benchmark for official OmniVoice PyTorch already present in repo.
- en-US/pl-PL/vi-VN only when provider supports them; names/numbers/facts locks.
- New voice review/authorization records; portrait reframe profile.

Exit: AC-08/18/19 with actual provider measurements; no auto-download or paid fallback.

### Phase 6 — UI/QC hardening (P2)

Deliverables:

- Vietnamese V2 panel: story/style, storyboard locks, voice/audio, timeline/subtitles, QC/export.
- Revision/status/progress/cancel/retry actions wired to real services.
- Windows/desktop path, log redaction, failure/cancel/restart tests.

Exit: AC-15/20/22/23 + full regression; legacy project never forced into V2.

### Phase 7 — Analytics (P3, optional)

Authorized analytics import only; store nulls for missing values, cohort/A-B evidence and versioned rule calibration. No fake retention/viral prediction.

## Feature flags và default

```text
existing project: engineMode=legacy
new project:      engineMode=legacy
v2Enabled:        false
smartTimeline:    true only when v2Enabled=true
audioDesign:      true only when v2Enabled=true
omnivoiceAdapter: false unless local healthcheck passes
i2vEnabled:       false
```

V2 settings are optional in saved project data. Missing settings resolve to the legacy profile; an old app can still read the old project shape. No default provider, voice, aspect ratio or locale changes in this rollout.

## Test/benchmark matrix

- Unit: schema negative cases, frame clock 24/1 and 30000/1001, timeline coverage, cache invalidation, state transitions, redaction and path traversal.
- Integration: offline fake providers marked `test-only`, Remotion/FFmpeg synthetic 3-shot media, missing asset/audio, Unicode, irregular fps, full-range color warning.
- E2E: legacy project render, V2 preview, V2 final 16:9, optional 9:16, cancel/restart, export report.
- Audio: final LUFS/true peak/LRA, decoded duration delta ≤1 frame, licensed speech fixture WER only when ASR is available.
- Human review: visual consistency/motion/voice clarity/semantic sync/pacing 1–5 rubric; report reviewer count and limitations.
- Benchmark: OS/CPU/RAM/GPU, provider/model, cold/warm, wall time/RTF, cache hit, RSS, disk, output bytes, loudness and warnings.

## Migration and rollback

- Phase 1–3 do not require DB migration; use optional JSON field and artifact manifest.
- If persistent stage tables become necessary, use additive Supabase migration only after backup/restore rehearsal and legacy smoke.
- Rollback is feature flag off + prior revision/output; no downgrade migration is required.
- Never overwrite approved/final artifacts; use revision-specific paths and atomic commit.

## Decisions needed later

No breaking decision is required to start Phase 1. Before Phase 5, the user must approve any new locale/voice reference rights and any provider that may incur cost. Before changing the default for new projects from legacy to V2, the user must accept the Phase 1–6 exit evidence.
