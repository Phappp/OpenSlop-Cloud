# V2 phase reports

## Phase 0 — audit

Status: complete for the current repository snapshot.

- Branch checkpoint: `codex/v2-upgrade-audit`.
- Legacy path remains OSML → generation queue/snapshots → `resolveElements` → `buildRenderLayout` → Remotion render.
- Existing project JSON remains compatible; no database migration was run.
- Baseline regression: 339 test files passed, 4 failed, 2 skipped; 2,654 tests passed, 4 failed, 4 skipped.
- The four baseline failures are listed in `BASELINE_AND_GAP.md` and are not attributed to V2.

## Phase 1 — foundation

Status: implemented and tested.

- Added versioned Zod contracts, timeline JSON Schema, feature flags, rational frame clock, cache key, job transitions, safe log helper, atomic artifact writer and export checksum helper.
- Added optional `engineSettings` to `ProjectDataSchema`; missing settings resolve to Legacy and are not written back automatically.
- Added path traversal protection for asset manifest relative URIs.
- Foundation unit tests: 8/8 passed.

## Phase 2 — voice adapter and smart timeline

Status: core planner implemented; production voice alignment remains provider-dependent.

- Added deterministic Legacy project adapter for OSML/scenes/snapshots. It preserves source data and requires explicit rights approval for visual candidates.
- Added timestamp adapter that converts real provider word timestamps only. Empty OmniVoice timestamps produce a warning and no fabricated alignment.
- Added Smart Timeline planner with actual narration duration, rational FPS math, beat references, locked shot support, subtitle cues and continuous coverage through intentional pauses.
- 78-second fixture result: 24 shots, 3.26s average including tail, actual narration cue 78.0s, timeline 78.25s at 24fps; target 20–26 shots is met.

## Phase 4 — character consistency and hybrid motion

Status: guardrails started; visual renderer and human visual QC are not complete.

- Added explicit A0–A4 tier selection with profile caps, I2V-off default, importance/motion-need gates and budget-aware fallback warnings.
- CPU Lite cannot select A3/A4; A4 requires Cinematic High, explicit I2V enablement and an approved shot/time budget.
- No I2V/GPU provider is called by this change, and no visual quality claim is made without decoded media and human review.

## Phase 3 — audio, subtitle, QC, export

Status: offline core implemented; not yet wired as the final V2 render/export path.

- Added SRT/VTT export, EBU R128/true-peak QC probe, QC report gates, atomic export manifest and SHA-256 checksums.
- V2 plan API is available at `/api/cinematic/v2/plan`; owner-checked Legacy adapter is at `/api/cinematic/v2/project`.
- Existing reference output remains the only measured video baseline: 78.125s video / 78.187s audio, 1920×1080, 24fps, ~170MB, -20.7 LUFS, -5.9 dBTP, LRA 8.4. No new V2 render was claimed from these core services.

## Verification after V2 changes

- `npm run typecheck`: PASS.
- `npm run build`: PASS; Next recognizes both V2 routes.
- Targeted ESLint for V2 and touched project code: PASS.
- `npx vitest run lib/cinematic-v2/__tests__`: 5 files, 20 tests passed.
- Full `npm run test:run`: 344 files passed, 4 failed, 2 skipped; 2,674 tests passed, 4 failed, 4 skipped. The same four baseline failures remain; no new V2 failure appeared.

## Not yet accepted

Phases 4–7 are intentionally not marked complete. Character/style revision registry, per-shot motion/render compiler, localization/portrait workflow, UI timeline/QC controls and authorized analytics still need implementation and real-provider/human review evidence. V2 is therefore not enabled by default and Legacy remains the only automatic render path.

## Vast.ai Cloud Image Generation Engine — live RTX 3060 phase

Status: completed for the authorized RTX 3060 test; instance destroyed after artifact backup.

- Added read-only Vast.ai status and offer search through the official CLI, with no API key in source or logs.
- Locked the test policy to one verified on-demand GPU: RTX 3060 ≤ `$0.09/h`, RTX 3090 fallback ≤ `$0.20/h`, system RAM ≥ 32GB, disk ≥ 100GB, reliability ≥ 99%, test budget ≤ `$5`, maximum runtime 2h and idle timeout 5 minutes.
- Added offer ranking, worst-case GPU/storage/bandwidth estimate, budget/concurrency checks and an explicit confirmation-gated instance-create route. The later authorized test rental used this guardrail.
- Added ComfyUI HTTP transport (`/prompt`, `/history`, `/upload/image`, `/view`), a wrapper `/generate/sync` transport, and an authenticated `/api/vastai/generate` bridge that stages up to three reference images into ComfyUI before submission. Existing providers remain unchanged.
- Provisioned offer `67528507` as instance `67756823` on one verified RTX 3060. The offer passed the policy checks: GPU $0.064/h, all-in GPU+storage $0.110296/h, 12GB VRAM, 94.5GB host RAM, 100GB container disk and 0.9953 reliability.
- Installed ComfyUI 0.50.0, the official FLUX.2 Klein 4B Distilled template assets, Qwen text encoder and VAE. Health check passed on both native ComfyUI and the API wrapper.
- Live smoke tests passed: T2I (14.505s), one-reference I2I (10.525s), and two-reference editing (14.532s). All used 1024×576, 4 steps and batch size 1.
- Live quality test passed 10/10 images. Live production batch passed 100/100 images with no retry or OOM: generation mean 8.835s, generation P95 10.131s, wall mean 9.010s, wall P95 10.510s, peak GPU 11,693MiB/12,288MiB. This is about 399.5 images/hour for the tested I2I workflow.
- Compatibility tests passed on the same instance: FP8 (6.719s, peak 11,589MiB), GGUF Q5_K_M (10.164s, peak 11,069MiB), GGUF Q4_K_M (7.133s, peak 10,653MiB), and VAE tiling (12.858s, peak 11,635MiB). ComfyUI logs also showed async weight offloading; a separate `--lowvram` run was not needed after the stable configuration passed.
- Added the production-safe watchdog script with budget and runtime stop guards. After verifying the downloaded archive, checksums, completed reports and zero pending work, instance `67756823` was destroyed with the user's authorization; `show instance` returns `instances: null`, `show instances` returns `[]`, and storage billing for it has ended.
- Added additive `vastai_settings` migration with RLS and immutable safety bounds; existing projects, providers and data are unchanged.
- Applied migration `010_create_vastai_settings.sql` to the running custom local Supabase stack after a dry-run showed it was the only pending migration.

Verification for this increment:

- `npm run typecheck`: PASS.
- Targeted ESLint for Vast.ai routes, policy and settings UI: PASS.
- `npx vitest run lib/vastai/__tests__`: 2 files, 7 tests passed.
- Full `npm run test:run`: 353 files passed, 2 skipped; 2,701 tests passed, 4 skipped; exit code 0.
- `npx next build --experimental-build-mode=generate`: PASS; all Vast.ai routes were included in the production route table.
- Targeted ESLint for `lib/vastai`, `app/api/vastai` and the settings UI: PASS. The repository-wide lint command also scans `.venv-omnivoice` bundles; it was not used as the source-quality gate.
- Instance runtime was 3,843.4 seconds (~64.1 minutes). Estimated all-in runtime charge was about `$0.118` at the observed `$0.110296/h` rate, below the authorized `$0.50` session budget. The instance is now destroyed, so no storage charge remains for it.
- Artifacts, raw reports, workflows and generated images were downloaded to `tmp/vastai/instance-67756823/vastai-final-artifacts.tar.gz`; local SHA-256: `F57155587B0BFC06A3EFCE8948E149BDCD02A6C4368CD0568A49F1B7DE097887`. `BACKUP_MANIFEST.json` records the destroy guard and required archive entries.

## Vast.ai Production Optimization V2 — implementation increment

Status: implemented offline; no new GPU was rented in this increment.

- Added `vastai` as an image provider/model and made FLUX.2 Klein the recommended image model for new, unpinned generation while existing pinned projects and providers remain valid.
- Added Persistent, Stop and Ephemeral lifecycle modes. Ephemeral destruction is guarded by zero pending jobs, verified downloads and valid checksums.
- Added a reusable pinned deployment template for the live-compatible ComfyUI image, FLUX.2 Klein files, GGUF node and single-flight/VAE-tiling safeguards.
- Added the production pipeline planner: script → Character Bible → Environment Bible → Scene Plan → prompt/reference preparation → deduplicated image batch → QC → download → cleanup → video continuation.
- Added deterministic Character Bible reference selection, avoiding face recognition as the sole consistency criterion.
- Added separate technical success, visual quality review, consistency, prompt adherence and duplicate-image metrics; technical success no longer counts as visual acceptance.
- Added adaptive inference policy near the 12GB VRAM ceiling, retry/budget/duplicate-instance guards and Stop-versus-Destroy cost comparison.
- Added `/api/vastai/production` for the real hand-off plan and `/api/vastai/lifecycle` for confirmation-gated start/stop/destroy. The settings card now lets the user choose the lifecycle mode and shows live benchmark history.
- Pinned new provisioning to the benchmarked image `vastai/comfy:v0.50.0-cuda-13.2-py312`; automatic/moving container tags are no longer used.
- Three-reference generation is supported in the planner and provider bridge, but was not re-rented after the authorized instance was destroyed; it remains an explicit live validation item.
- Migration `011_add_vastai_operation_mode.sql` was initially blocked while the local Supabase stack was stopped; it was applied and verified in the V2.1 hardening section below.

## Vast.ai V2.1 — final production hardening

Status: implemented and verified offline; no GPU was rented.

- Restarted the partial local Supabase stack with `stack stop` + `stack start` without resetting it.
- Created a pre-migration schema backup at `tmp/supabase/pre-v21-migration.sql` (SHA-256 `749B940FE4D1119450713454BD2BC9674AAA4BBEF2843A6B200379E2BEA96F95`).
- Applied migrations `010` and `011`; verified migration history `001` through `011`, `operation_mode` default `ephemeral`, and constraints for `persistent`, `stop` and `ephemeral`.
- Ran a transaction-only round-trip for all three modes and rolled it back; no user data was changed.
- ESLint now ignores only generated/dependency directories (`.venv*`, `node_modules`, `.next`, `dist`, `build`, `coverage`, `tmp`); full `npm run lint` passes.
- Added managed-instance ownership checks: lifecycle cannot mutate an instance outside the current Vast account or without the `openslop-` label prefix.
- Added restart-safe production checkpoints, duplicate job detection and completed-job resume logic.
- Added an offline 24-scene, 3-character, 3-environment acceptance fixture. It does not claim generated media and does not rent a GPU.
- Added deployment manifest/bootstrap with model revision, license metadata, custom-node revision, workflow files and fail-before-rental checks for image digest and model checksums. The pinned Docker digest is now captured read-only from the registry; model file checksums still must be supplied from the exact selected worker bundle before a new rental.
- Added Vietnamese user documentation at `docs/vastai.md`.

V2.1 verification status:

- Local DB migration/schema/round-trip: PASS.
- Full ESLint: PASS.
- Typecheck: PASS.
- Full test suite: 353 files passed, 2 skipped; 2,705 tests passed, 4 skipped.
- Production build (`npm run build`): PASS; Vast.ai routes are present in the production route table.
- Git diff check: PASS.
- Live 3-reference generation and final video acceptance: NOT RUN; requires a new explicit GPU confirmation.

Read-only offer snapshot for the next acceptance run:

- Best current matching offer: `58859688`, RTX 3060 12GB, 73.66GB system RAM, reliability `0.9952754`, disk `878.87GB`, GPU/all-in listed hourly rate `$0.0569259` plus listed storage `$0.0009259`.
- Two-hour upper estimate from the exposed GPU/storage fields: approximately `$0.1157`; bandwidth pricing was not exposed and remains an unknown to verify before rental.
- Expected pure inference time for the 24-scene offline fixture is approximately 3.6 minutes at the measured 399.5 images/hour. Cold start/model loading was not captured in the authorized archive, so it is not included as a fabricated number.
- No instance was created from this offer search.

## Vast.ai Minimal Storage & Ephemeral Optimization

Status: implemented offline; no new GPU was rented.

- Read-only Docker Registry audit captured the pinned image digest `sha256:5b99dcfcf266b93772ac0f40d2188e185975acfd3e69209f005794fb20e7b10e`, 37 compressed layers and approximately 7.91 GiB compressed size.
- The authorized artifact archive contains 30 files / approximately 316.79 MiB. It contains generated outputs, workflows and reports, but no Docker overlay measurement, ComfyUI install snapshot, model weights, dependency tree or `df/du` trace; unpacked peak disk therefore remains unmeasured.
- The selected Distilled FP8 bundle is three pinned files totaling 12.4518 GB decimal / 11.5967 GiB. The default worker downloads only those files via direct per-file Hugging Face requests; Base, Q4, Q5 and alternate checkpoints are excluded.
- Conservative offline estimate: 40.5067 GiB working disk; 41 GiB rounded minimum estimate and 45 GiB recommended Ephemeral container disk. A 32 GiB host is a preflight floor only, not a live-validated capacity claim.
- Added local-download checksum gates and temporary-worker cleanup helpers. Long-lived project data remains local; remote outputs/references are eligible for deletion only after all local receipts are present, checksums match and pending jobs are zero.
- Offer ranking now considers GPU plus exposed storage hourly cost before raw GPU price. Stop-versus-destroy comparison accepts model-download bandwidth and cold-start inputs.
- Database migrations `012_vastai_ephemeral_storage_policy.sql` and `013_vastai_ephemeral_disk_revision.sql` preserve existing rows while setting the future default to 45 GiB with a 32 GiB hard floor. Default operation mode remains Ephemeral; no persistent volume is created by the rental route.

### Billing verification for instance 67756823

Vast.ai invoice data reports **$1.568** for the 1-day charge. The user-visible amount was reported as **$1.56**; the CLI payload is the more precise source available in this audit, so I do not treat the `$0.008` presentation difference as a separate GPU charge. It is not GPU-only:

- GPU: `$0.061` for 0.953 hours at `$0.064/h`.
- Disk: `$0.370` for 7.993 hours at `$0.046/h`.
- Download bandwidth: `$1.104` for 20.7 GB at `$0.053/GB`.
- Upload bandwidth: `$0.033` for 0.6 GB at `$0.053/GB`.

The bandwidth download component is the dominant cost. Destroying the instance stopped future storage billing, but it could not reverse already-accounted transfer charges.
