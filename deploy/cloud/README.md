# OpenSlop Linux ARM64 deployment contract

This directory describes a reproducible deployment target. Phase 03.3 prepares
the contract and validates the image on GitHub's standard ARM64 runner; it does
not provision OCI, create a Supabase project, or deploy a public endpoint.

## Container contract

The root `Dockerfile.cloud` uses the locked `package-lock.json`, runs
`npm ci --ignore-scripts`, builds once, and starts the installed Next.js CLI on
`0.0.0.0:3000` as the unprivileged `openslop` user. The image is intentionally
stateless. The application source currently does not emit Next.js standalone
output, so the runtime stage retains the built application tree and locked
runtime dependencies; `.dockerignore` excludes Git history, environment files,
local data, generated media, backups, and build caches.

Build and run commands are examples for a future approved host; they were not
executed against an owner production host in Phase 03.3:

```sh
docker build --platform linux/arm64 -f Dockerfile.cloud -t openslop:cloud .
docker run --rm --name openslop \
  --env-file /etc/openslop/openslop.env \
  --publish 127.0.0.1:3000:3000 \
  openslop:cloud
```

The real env file must be outside the repository with owner-only permissions.
The committed `deploy/cloud/.env.example` is a placeholder template, not a
working credential file. Do not use Docker `ARG`, image labels, or build logs
for secrets. The hosted object-store token is server-only; the browser may
receive only the explicit public runtime allowlist.

The Phase 03.2 cloud run built and started this image successfully on
`ubuntu-24.04-arm` with a synthetic runtime contract. That validates image
startup and HTTP behavior, not real authentication, storage, rendering, or AI
provider connectivity.

## Production startup and recovery

Use a release directory containing the reviewed source checkout or image
digest. Keep the runtime file outside Git and outside the image:

```sh
install -d -m 700 /etc/openslop
install -m 600 /secure/input/openslop.env /etc/openslop/openslop.env
docker build --platform linux/arm64 -f Dockerfile.cloud -t openslop:cloud-REPLACE_WITH_COMMIT .
docker run --detach --name openslop \
  --restart unless-stopped \
  --env-file /etc/openslop/openslop.env \
  --publish 127.0.0.1:3000:3000 \
  --log-opt max-size=10m --log-opt max-file=3 \
  openslop:cloud-REPLACE_WITH_COMMIT
```

After startup, check `docker inspect openslop` and request
`http://127.0.0.1:3000/api/runtime-config` locally. A healthy response means
the runtime contract parsed; it does not prove that a user can authenticate or
that a provider is configured. Put a reverse proxy in front of the loopback
port only after the health check passes.

For a controlled shutdown, use `docker stop --time 30 openslop`. Do not reset
the database or delete the external storage. For recovery, preserve the
failed image/container logs, restore the last known-good image tag and reverse
proxy configuration, and re-run the read-only health and login-page checks.
Use one supervisor (Docker restart policy, systemd, or an approved equivalent)
per host; do not run competing supervisors.

## Required external services

- Supabase Auth and PostgreSQL must be an already provisioned, backed-up
  instance. Use the normal browser/server anon boundary and keep the
  service-role key server-only.
- Supabase Storage or the configured object store must persist generated media.
  The application container must not be treated as the media database.
- `OPENSLOP_RUNTIME_SUPABASE_URL`, anon key, secret key, blob URL, local bucket,
  and local-mode flag are runtime values. `/api/runtime-config` is a public
  allowlist and must never contain the secret key.
- Provider keys are optional per feature and are injected at runtime only.
  This phase performs no provider call and does not require hosted credits.

For a normal hosted deployment keep `OPENSLOP_RUNTIME_LOCAL_MODE=0`. Local mode
uses the in-process/local render path and additionally requires a Remotion
bundle, Chrome Headless Shell, and the host's media/render dependencies. The
hosted render path uses the configured Remotion Lambda/S3 contract instead;
neither path is provisioned by this phase.

## External Supabase integration contract

Configure the following values only in the protected host runtime file:

| Value                                  | Boundary and requirement                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `OPENSLOP_RUNTIME_SUPABASE_URL`        | HTTPS project URL; no embedded username, password, or fragment.                                                 |
| `OPENSLOP_RUNTIME_SUPABASE_ANON_KEY`   | Browser-visible anon key delivered through the explicit runtime response; enforce Supabase RLS.                 |
| `OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY` | Server-only service key used by server-side storage/job paths; never serialize, log, or put in `NEXT_PUBLIC_*`. |
| `OPENSLOP_RUNTIME_LOCAL_BUCKET`        | Existing bucket name when local mode uses Supabase Storage. Keep it stable across upgrades.                     |
| `OPENSLOP_RUNTIME_LOCAL_MODE`          | Use `0` for hosted rendering; use `1` only after ARM64 local rendering has been separately validated.           |
| `OPENSLOP_RUNTIME_BLOB_URL`            | Public base URL for the selected object store. It is not a credential.                                          |
| `BLOB_READ_WRITE_TOKEN`                | Server-only token for the hosted Vercel Blob path; never expose it to the browser or image layers.              |

Supabase Auth must be configured by the owner in the external project: set the
production Site URL to the exact HTTPS origin and add the exact callback URL
`https://<production-host>/auth/callback` for each enabled provider. The
application derives the callback origin from the current request, so do not
use a wildcard or leave localhost as the production redirect. Password and
magic-link flows still require the same origin allowlist.

For local-mode media, create and back up the configured Storage bucket before
starting the application. Keep the bucket and object paths owner-scoped under
the existing database/RLS policy model; server-side uploads use the secret
client and browser uploads use the application-issued upload path. Do not make
the database or service-role key public. Hosted AssetBundle writes currently
use the configured Vercel Blob token and public asset access; do not store
private user data in those public bundles without a separate storage/privacy
change.

Allow the exact application HTTPS origin in Supabase Auth and any required
Storage CORS configuration. Do not use `*` for credentialed browser access.
Back up PostgreSQL and Storage/object data independently, test a restore in a
separate location, and record the migration and bucket-policy revisions before
an application upgrade. No external Supabase project or database is created
by this repository.

## Process, health, and HTTPS

Use one supervised application process per instance (systemd, an approved
container supervisor, or equivalent) with restart-on-failure, bounded logs,
resource limits, and a documented stop procedure. The image health check calls
`GET /api/runtime-config` and is healthy only when the supplied runtime contract
is valid. A `200` health response is not proof that a real user can authenticate
or that a provider is configured.

Put Caddy, Nginx, or an equivalent reverse proxy in front of the loopback
container. Terminate TLS there, forward only to `127.0.0.1:3000`, preserve the
required host/proto headers, and expose only HTTPS through the firewall. For a
single-user installation prefer a private subnet, VPN, or explicit IP allowlist
and keep Supabase credentials out of browser-visible configuration.

The application is a single-owner personal studio, not a multi-tenant service.
Protect it with the existing Supabase password/session boundary plus a private
network, VPN, or explicit reverse-proxy allowlist. Do not add public signup,
organization roles, or a second identity system as an infrastructure shortcut.
The reverse proxy should preserve the original host and HTTPS scheme, set a
bounded request/body limit, and forward only to loopback. Keep port 3000 closed
at the firewall.

The Docker `json-file` rotation example above is a minimum operational guard;
the host must also ship or archive logs to an owner-controlled location with
access restrictions and a retention policy. Never put runtime files, cookies,
tokens, Supabase keys, or provider responses into log archives. Monitor
container restarts, health-check failures, disk pressure, and memory pressure.

No Docker Compose file is present or required for the current one-container
contract. Adding Compose would be justified only for a separately approved
multi-process deployment with explicit service ownership and backup rules; it
must not be used to recreate a full local Supabase stack on the cloud host.

## Persistent data, backup, and rollback

The container filesystem is disposable. Persist the external Supabase database,
Storage/object store, and their backups. If a future local-render deployment
uses a host directory for operational exports, mount a dedicated path such as
`/var/lib/openslop/` and back it up separately; do not mount the source tree or
the Docker socket.

Before an upgrade:

1. Record the Git commit, image digest, runtime configuration revision, and
   database migration state.
2. Take a verified database and object-storage backup.
3. Start the new image beside the old image on a private port and check the
   health endpoint, login redirect behavior, static assets, and a read-only
   project page.
4. Switch the reverse proxy only after the checks pass.
5. Roll back the image and proxy revision if health or data checks fail; never
   reset the database as a rollback mechanism.

## ARM64 media compatibility matrix

The matrix distinguishes package/platform evidence from a real ARM64 host
render test. Phase 03.2 verified the Node/Next/Sharp dependency resolution and
the production container HTTP startup on a native ARM64 GitHub runner. It did
not execute media generation.

| Component                        | ARM64/install and license note                                                                                                                | Runtime and memory considerations                                                          | Status                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Node.js 24.22.1                  | Official `node:24.22.1-bookworm-slim` ARM64 image; Node.js license notice applies.                                                            | Base runtime for the web process; reserve memory for Next.js and native modules.           | ARM64 image build and startup verified; host production sizing unverified.               |
| Next.js 16.4.6 and SWC           | Locked npm package plus the platform SWC optional dependency; Next.js packages are MIT.                                                       | Build needs substantially more transient memory than idle serving.                         | Native dependency resolution and production build verified on ARM64 runner.              |
| Sharp 0.35.5                     | Locked `sharp`/platform optional package; package metadata reports Apache-2.0.                                                                | Native image transforms can spike memory with large inputs.                                | Dependency resolution and image startup verified; real image workload unverified.        |
| Remotion 4.0.481                 | Locked npm packages; Remotion license terms are in the package LICENSE.md.                                                                    | Local rendering needs a bundle and a browser; render jobs should be one at a time on A1.   | ARM64 local render unverified. Hosted Lambda/S3 path remains the preferred cloud option. |
| Chromium / Chrome Headless Shell | Must come from an approved ARM64-compatible Remotion/browser installation; Chromium licensing and notices must be preserved by the installer. | Browser processes are high-memory and may leave child processes after cancellation.        | Not installed or exercised in the cloud image.                                           |
| FFmpeg                           | Use an approved distro/static package and retain its LGPL/GPL build notices as applicable.                                                    | Codec work is CPU- and memory-intensive; limit concurrency and output size.                | Not bundled or verified on ARM64.                                                        |
| Video rendering worker           | Keep outside the web process, supervised, cancellable, and connected to external storage.                                                     | One render at a time is the initial A1 policy; persist only job state and output metadata. | Architecture documented; no live ARM64 render test.                                      |
| Audio processing worker          | Use only locked/approved native packages or an external worker; retain license notices.                                                       | Serialize CPU-heavy TTS/STT/audio work with video and Chromium.                            | No cloud audio execution in this phase.                                                  |

Do not claim local Remotion, Chromium, FFmpeg, video, or audio readiness until
the exact ARM64 host installation has been tested with a small fixture and a
bounded process timeout. Do not download large models as part of deployment.

## Oracle OCI ARM64 prerequisite review

The official [Always Free Resources documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
states that Always Free compute is created in the tenancy's home region and
that OCI Ampere A1 capacity is subject to temporary `out of host capacity`
errors. For an Always Free tenancy, the A1 allowance is described as the first
1,500 OCPU-hours and 9,000 GB-hours per month, equivalent to **2 OCPUs and 12
GB of memory total** across A1 instances. The same page documents 200 GB of
Always Free block-volume storage and five volume backups; the actual boot-volume
minimum and available capacity must be checked in the Console for the selected
region.

The [Compute shape documentation](https://docs.oracle.com/en-us/iaas/Content/Compute/References/computeshapes.htm)
identifies `VM.Standard.A1.Flex` as Arm-based and not Windows-supported. A
future host must therefore use a Linux ARM64 image, select only the
Always-Free-labelled shape/resources in the home region, and confirm capacity
before creation. Oracle registration, account status, quotas, shape capacity,
networking, and regional availability remain owner-side prerequisites; this
repository does not create or upgrade an OCI account.

The Phase 03.2 cloud runner had 4 CPUs and 14.18 GB available RAM, but that is
not the OCI Always Free host contract. OpenSlop's Next.js process, Supabase
external calls, and the selected rendering strategy must be load-tested within
the smaller 2-OCPU/12-GB allowance before any production decision.

### Initial A1 resource budget

These are planning estimates, not measurements from an OCI host. The first
deployment should reserve the following envelope and refuse concurrent jobs
when the measured host headroom is lower:

| Component                        | Required?    | Estimated RAM | Estimated CPU policy | Scheduling                         |
| -------------------------------- | ------------ | ------------: | -------------------- | ---------------------------------- |
| OS, Docker, supervision, logs    | Yes          |    1.5–2.0 GB | 0.2–0.4 OCPU         | Always reserved                    |
| Next.js web container            | Yes          |    1.0–2.0 GB | 0.4–0.8 OCPU         | Always-on, low request concurrency |
| Supabase PostgreSQL/Auth/Storage | No, external |    0 GB local | 0 OCPU local         | External service                   |
| Background job queue/worker      | Optional     |    0.5–1.5 GB | 0.3–0.6 OCPU         | One job at a time                  |
| Codex CLI/App Server child       | Optional     |    0.5–1.5 GB | 0.3–0.8 OCPU         | Never concurrent with local render |
| Remotion renderer                | Optional     |    2.0–4.0 GB | 0.8–1.5 OCPU         | Run alone; prefer hosted Lambda    |
| Chromium/Chrome Headless Shell   | Optional     |    0.5–1.5 GB | 0.2–0.8 OCPU         | Child of one render only           |
| FFmpeg/audio processing          | Optional     |    0.5–2.0 GB | 0.4–1.0 OCPU         | Serialize with video/Chromium      |

The mandatory web baseline plus OS reserve is the only always-on plan. The
background worker, Codex child, and local media pipeline are mutually
exclusive until measured load tests prove otherwise. If local rendering is
needed, disable or pause Codex and nonessential jobs, enforce one active
Chromium/FFmpeg process, and leave swap/disk headroom for crash recovery.
Supabase and object storage should remain external; running them on the same
2-OCPU/12-GB host is outside this contract and is not assumed feasible.

## Codex and rendering boundary

The image does not contain Codex authentication, OAuth caches, a Codex App
Server, or an API key. If Codex child-process execution is later required, it
must be a separately supervised local integration with an explicit lifecycle,
no public endpoint, and credentials stored outside the image. Do not copy
`auth.json`, cookies, tokens, or local project data into the container.

The future Codex Text, ImageGen, and App Server design is a private worker
boundary, not a public Next.js endpoint. The web process should create a
project-scoped job record and enqueue bounded work; a supervised worker should
resolve the approved local Codex executable, start one child process without a
shell, retain only sanitized bounded logs, and persist status/IDs rather than
credentials. Cancellation must terminate the child process group, enforce a
timeout, record the terminal state, and leave any validated output for an
explicit import step. The worker must not read arbitrary paths, expose an MCP
or app-server port publicly, or accept a user-supplied credential path.

Codex CLI authentication is a local capability verified in the original
Windows OpenSlop work, not a cloud capability verified by Phase 03.2. A future
cloud integration must use a separately approved credential store and lifecycle
design; it must not copy local `.codex` files, OAuth caches, browser cookies, or
tokens into the repository, Docker context, image, logs, or public runtime
configuration. API-key authentication and hosted provider credits remain
separate from the local ChatGPT/Codex session and are not interchangeable.

Remotion/Chrome/FFmpeg availability is a separate host capability. The current
container contract uses hosted rendering when local mode is disabled; it does
not claim that Chrome Headless Shell or FFmpeg are installed for local render
jobs. Validate those binaries and their ARM64 support in a separate approved
runtime phase.

## Shutdown and incident recovery checklist

1. Stop accepting traffic at the reverse proxy and record the current image
   digest, Git commit, runtime configuration revision, and migration revision.
2. Let an active request finish, then stop the container with a bounded grace
   period. Kill only the owned worker/container process tree if it does not
   exit; never kill unrelated host services.
3. Preserve redacted application/worker logs and the job IDs needed to resume
   or mark work failed. Do not preserve raw credentials or cookies.
4. Verify PostgreSQL and object-storage backups independently before rollback.
5. Restore the last known-good image and proxy configuration, run health/login
   and read-only project checks, then reopen the reverse proxy.
6. If data or storage integrity is uncertain, keep the service private and
   restore into a separate target for comparison. Never use database reset as
   an incident-recovery operation.
