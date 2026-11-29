# OpenSlop Linux ARM64 deployment contract

This directory describes a reproducible deployment target. Phase 02 does not
build this image, provision OCI, create a Supabase project, or deploy a public
endpoint.

## Container contract

The root `Dockerfile.cloud` uses the locked `package-lock.json`, runs
`npm ci --ignore-scripts`, builds once, and starts the installed Next.js CLI on
`0.0.0.0:3000` as the unprivileged `openslop` user. The image is intentionally
stateless. The application source currently does not emit Next.js standalone
output, so the runtime stage retains the built application tree and locked
runtime dependencies; `.dockerignore` excludes Git history, environment files,
local data, generated media, backups, and build caches.

Build and run commands are examples for a future approved host; they were not
executed in Phase 02:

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
for secrets.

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

The Phase 02 cloud runner had 4 CPUs and 14.21 GB available RAM, but that is
not the OCI Always Free host contract. OpenSlop's Next.js process, Supabase
external calls, and the selected rendering strategy must be load-tested within
the smaller 2-OCPU/12-GB allowance before any production decision.

## Codex and rendering boundary

The image does not contain Codex authentication, OAuth caches, a Codex App
Server, or an API key. If Codex child-process execution is later required, it
must be a separately supervised local integration with an explicit lifecycle,
no public endpoint, and credentials stored outside the image. Do not copy
`auth.json`, cookies, tokens, or local project data into the container.

Remotion/Chrome/FFmpeg availability is a separate host capability. The current
container contract uses hosted rendering when local mode is disabled; it does
not claim that Chrome Headless Shell or FFmpeg are installed for local render
jobs. Validate those binaries and their ARM64 support in a separate approved
runtime phase.
