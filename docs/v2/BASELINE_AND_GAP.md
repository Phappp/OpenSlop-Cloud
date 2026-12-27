# V2 Phase 0 — Baseline và khoảng trống

Ngày audit: 23/12/2026  
Repo: `OpenSlop-Cloud`  
Checkpoint: branch `codex/v2-upgrade-audit`  
Engine mục tiêu: `AI_CINEMATIC_STORYTELLING_ENGINE_V2.0.md`

## Phạm vi và nguyên tắc bảo toàn

Đặc tả V2 là thiết kế mục tiêu, không phải mô tả source hiện tại. Audit này chỉ ghi nhận những gì có trong repo và không giả định provider, database hay workflow khác với code thực tế.

Worktree đã có thay đổi chưa commit từ các tích hợp trước khi audit bắt đầu. Các thay đổi đó được giữ nguyên; không dùng `git reset`, `git checkout`, `git stash`, không xóa dữ liệu và không sửa `.env.local`.

## Trạng thái source control

- Branch gốc trước audit: `main`, `main...origin/main`.
- Branch checkpoint hiện tại: `codex/v2-upgrade-audit`.
- Worktree ban đầu có 24 file tracked sửa và nhiều file untracked, chủ yếu liên quan Claude Code Local, Codex image generation và OmniVoice PyTorch.
- Chưa có migration V2 nào chạy trên Supabase.
- Các file `.env.local`, `.next`, `node_modules` và `.venv-omnivoice` không được đưa vào thay đổi V2.

## Inventory thực tế

| Khu vực                     | Vị trí thực tế                                                                  | Hiện trạng                                                                                        | Bảo toàn / điểm cắm V2                                                          |
| --------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| UI/editor                   | `app/projects/[id]`, `app/components/canvas`, `app/components/player`           | React/Next App Router, editor canvas, player, storyboard, timeline, captions                      | Thêm panel/preset V2 incremental; không thay editor cũ                          |
| Script/story                | `lib/canvas`, `lib/project`, `lib/script`, Sloppy tools                         | OSML/Slate canvas; scene marker; script settings                                                  | `ProjectAdapter` đọc OSML và tạo DTO V2, giữ source nguyên bản                  |
| Project persistence         | `projects` row, `canvas_versions`, `element_history`                            | Canvas/script/store/snapshots lưu JSON trong Supabase Postgres                                    | Additive field/manifest; project cũ mặc định legacy                             |
| Generated asset persistence | Vercel Blob hosted, Supabase Storage local                                      | Asset result lưu qua bundle/provider routes                                                       | Asset manifest V2 chỉ tham chiếu URI + checksum, không chuyển storage           |
| Generation graph            | `lib/generation/*`                                                              | Dependency graph, stale reason, snapshots, queue client                                           | Map `stage`/dependency V2 quanh graph hiện tại, không fork queue                |
| Queue/jobs                  | `app/api/queues`, `lib/api/jobs.ts`, `process-job.ts`, Vercel Queue/local queue | Job state hiện tại là pending/processing/completed/failed; retry polling cho provider             | Bổ sung stage metadata/idempotency/checkpoint dạng additive                     |
| TTS                         | `lib/connectors/tts`, `lib/providers/tts`, Cartesia/MOSS/OmniVoice              | TTS provider abstraction hiện tại là generate bundle; OmniVoice PyTorch local đã có               | Reuse `TTSProvider`; thêm voice direction/alignment adapter, không đổi default  |
| Image/video                 | `lib/providers/image`, `lib/providers/video`, Runware/Codex/mock                | Provider adapters, references/previous visual plugins                                             | Style/asset registry V2 bọc reference hiện có                                   |
| Audio/captions              | `lib/providers/audio-*`, `lib/captions`, Remotion `Audio`/captions              | Volume/fade, STT word timestamps, caption rendering; chưa có mix/stem/loudnorm QC                 | Thêm audio QC/mix wrapper và SRT/VTT export                                     |
| Render                      | `lib/render`, `remotion`, `/api/render`, local/Lambda backends                  | Layout hiện tại suy ra sequence từ scene + duration; local render dùng Remotion và ffprobe cơ bản | Smart Timeline compiler dùng frame clock; legacy layout giữ nguyên khi flag tắt |
| Export                      | Render job + AssetBundle                                                        | MP4 bundle và progress; chưa có manifest/QC report/thumbnail contract thống nhất                  | Bổ sung export manifest/checksum/QC sidecars                                    |
| Config                      | `.env.example`, `lib/env.ts`, project `ProjectDataSchema`                       | Env cho provider; project settings cho video/script/models/media                                  | Thêm V2 settings optional, mặc định legacy; không đổi env hiện tại              |
| Provider/account UI         | `app/components/settings`, provider catalog                                     | Hosted/BYOK/Codex/Claude Local/OmniVoice cards                                                    | Hiển thị capability thật; không show provider chưa ready                        |
| Logs                        | `lib/api/logger.ts` pino                                                        | Structured-ish pino nhưng chưa có V2 stage/correlation/redaction contract                         | Thêm safe V2 event helper, không log key/script/voice path                      |
| Tests                       | 347 test files, Vitest + Playwright                                             | Unit/integration route/provider/render/generation; e2e onboarding                                 | Thêm fixture V2 offline và regression legacy                                    |

## Workflow legacy hiện tại

1. User/Sloppy ghi script OSML và tạo content elements trong canvas.
2. Generation graph dựng dependencies, queue client gọi route asset.
3. Route tạo row `jobs`; local mode chạy `processQueuedJob`, hosted mode dùng Vercel Queue.
4. Provider tạo file/bundle và upload storage; snapshot trên client nhận result.
5. `loadProjectRenderLayout` đọc project + snapshots, `deserializeWithScenes` dựng scene, `resolveElements` lọc asset có result.
6. `buildRenderLayout` chia foreground/background/overlay/effect theo duration thực tế nhưng layout vẫn scene-oriented.
7. Remotion Player và local/Lambda render dùng cùng layout; render job poll progress rồi upload MP4.

### Hợp đồng dữ liệu đang đi qua pipeline

| Bước             | Input                                              | Output                                                   |
| ---------------- | -------------------------------------------------- | -------------------------------------------------------- |
| Canvas save      | OSML script + `ProjectData` + `GenerationSnapshot` | row `projects` / `canvas_versions`                       |
| Asset generation | connector type + model attrs + prompt              | job row → `BundleResponse` → snapshot                    |
| Layout           | saved project + snapshot result                    | `RenderLayout` với `series`, layered sequences, captions |
| Render           | `RenderLayout` + resolution                        | MP4 URL/size/duration trong render job                   |

## Baseline chạy được

Môi trường audit: Windows, Node/npm từ repo lockfile, Next `16.4.6`, TypeScript `5`, Vitest `4.1.12`, Remotion `4.0.481`.

| Lệnh                | Kết quả baseline                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` | PASS                                                                                                                        |
| `npm run test:run`  | 339 test files pass, 4 fail, 2 skip; 2.654 pass, 4 fail, 4 skip                                                             |
| `npm run lint`      | Đang chạy lâu do ESLint quét cả `.venv-omnivoice` và phát warning Babel/ESLint; cần chạy lại với phạm vi repo sau khi audit |
| `npm run build`     | Chưa chạy ở Phase 0 vì baseline test/lint còn đang thu thập và worktree có thay đổi người dùng                              |

### Lỗi baseline cần tách khỏi V2

1. `lib/workers/codex-imagegen/__tests__/handoff.test.ts`: Windows không cho tạo symlink trong test (`EPERM`). Đây là giới hạn quyền/OS của fixture, chưa phải lỗi V2.
2. `lib/api/__tests__/openslop-providers.test.ts`: test Runware timeout 5s khi import/provider setup.
3. `app/api/third-party/__tests__/routes.test.ts`: test route timeout 5s.
4. `app/api/v1/__tests__/routes.test.ts`: test image route timeout 5s.
5. Vitest có warning dynamic import ở `app/api/third-party/__tests__/routes.test.ts`.
6. Log test phát hiện một số lỗi được cố ý kiểm tra: missing API key, malformed tool JSON, invalid code, invalid upload path. Chúng không được coi là production failure vì test đang xác minh fail-closed behavior.

## Đo video tham chiếu đã có

Tài liệu đầu vào ghi nhận `C:\Users\Son\Downloads\output (1).mp4` từ cuộc trò chuyện trước; không tự coi đây là benchmark V2 mới. Các số đo đã có:

- 78,187 giây audio / 78,125 giây video, 1920×1080, 24 fps.
- H.264 High, AAC LC stereo 48 kHz; file khoảng 170 MB.
- Integrated loudness `-20,7 LUFS`, true peak `-5,9 dBTP`, LRA `8,4 LU`.
- 9 phân đoạn lớn; waveform có một pause khoảng 2,68 giây và nhiều pause ngắn.
- Khung hình lấy mẫu cho thấy phong cách stickman/graphic novel nhất quán.

Đây là baseline kỹ thuật tham chiếu, chưa có transcript đã xác minh, ASR/WER, subtitle sidecar, rights manifest, render benchmark cold/warm hoặc retention analytics.

## Khoảng trống so với V2

| Yêu cầu V2                                      | Mức hiện tại                                                          | Ưu tiên | Hướng triển khai tương thích                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------- |
| Project/story/asset/job/QC/export DTO versioned | Chưa có contract V2                                                   | P0      | Zod DTO + JSON Schema additive trong `lib/cinematic-v2`                         |
| Feature flags theo project/profile              | Chưa có engine flag                                                   | P0      | Optional `engineSettings`, default legacy; env chỉ là kill switch               |
| Frame-accurate timeline                         | Layout dùng giây rồi round ở Remotion                                 | P0      | `FrameClock`, timeline validator/compiler; legacy builder không đổi             |
| Beat/director/retention rules                   | Chưa có beat model độc lập                                            | P0      | Planner deterministic từ script/captions; LLM chỉ là optional adapter           |
| Voice direction/alignment                       | Timestamps phụ thuộc provider/STT, OmniVoice trả rỗng                 | P0/P2   | Segment policy + alignment adapter; confidence nullable, không bịa word timings |
| Audio ducking/loudnorm/stems                    | Có volume/fade nhưng chưa có mix QC                                   | P0/P1   | Audio analysis/mixer wrapper, đo hậu render                                     |
| Subtitle sidecars                               | Caption render trong Remotion                                         | P0/P1   | Generate SRT/VTT từ approved captions, burn-in giữ tùy profile                  |
| Style/character/prop revision registry          | Named assets/reference images có nhưng chưa có bible/revision         | P1      | Registry logical layer trỏ asset hiện có                                        |
| Hybrid motion A0–A2                             | MotionEffect/camera-like effects hiện có; chưa có tier contract       | P1      | Motion tier mapping quanh Remotion effect + safe fallback                       |
| Resume/idempotency/checkpoint                   | Jobs có claim/poll nhưng không có stage graph/lease/checksum contract | P0      | Additive V2 job metadata + deterministic cache keys                             |
| QC gates/evidence                               | Render chỉ probe H.264/dim/fps/duration                               | P0/P1   | QC report JSON với status/severity/evidence                                     |
| Color pipeline                                  | Source color chưa được xác định/convert có kiểm soát                  | P1      | Probe + warning; không gắn nhãn bt709 mù quáng                                  |
| Localization                                    | Language/script setting có; chưa có revision/replan locale            | P2      | Locale revision/service sau core timeline                                       |
| Portrait reframe                                | Aspect ratio tồn tại; chưa có subject-aware reframe                   | P2      | Profile riêng, review required                                                  |
| Analytics                                       | Không có authorized analytics import                                  | P3      | Optional, không giả metric                                                      |

## Rủi ro và quyết định không phá vỡ tương thích

- **Không đổi DB ngay:** V2 foundation dùng DTO/manifest trong project artifact; migration Supabase chỉ khi có nhu cầu persistence stage thực sự. Điều này giữ rollback app cũ.
- **Không đổi provider mặc định:** `legacy` vẫn là engine mode mặc định cho project cũ và project mới cho tới khi user nghiệm thu.
- **Không tải model/không gọi API trả phí:** OmniVoice chỉ dùng khi đã cài/enable và provider key hiện có; profile V2 budget mặc định paid provider = false.
- **Không clone voice thiếu quyền:** `reference_asset_id` chỉ hợp lệ khi rights status được approve; voice mới phải REVIEW_REQUIRED.
- **Không bịa transcript:** beat/alignment chỉ được đánh dấu provisional khi source không có transcript.
- **Không đưa business logic vào UI:** V2 modules sẽ ở `lib/cinematic-v2`; Route Handler chỉ parse/auth/orchestrate.

## Rollback / phục hồi

- Tắt `engineSettings.flags.v2Enabled` hoặc không đặt `engineSettings`: project quay về `buildRenderLayout` legacy.
- Nhánh checkpoint là `codex/v2-upgrade-audit`; không có migration phá hủy.
- Các artifact V2 ghi revision/manifest riêng, không ghi đè snapshot legacy.
- Trước mọi migration DB trong các phase sau: backup bản sao, đếm row/file, hash config/preset, smoke legacy, rồi mới đề xuất migration additive.
