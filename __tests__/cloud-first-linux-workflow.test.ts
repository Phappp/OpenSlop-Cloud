import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
	".github/workflows/openslop-cloud-first-linux.yml",
	"utf8",
);

describe("Cloud First Linux workflow", () => {
	it("is manual-only, bounded, and uses standard Linux runners", () => {
		expect(workflow).toContain("workflow_dispatch:");
		expect(workflow).toContain("ubuntu-24.04-arm");
		expect(workflow).toContain("ubuntu-24.04");
		expect(workflow).toContain("timeout-minutes: 45");
		expect(workflow).toContain("permissions:");
		expect(workflow).toContain("contents: read");
		expect(workflow).not.toContain("actions/upload-artifact");
	});

	it("pins official Node24-compatible action releases", () => {
		expect(workflow).toContain(
			"actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
		);
		expect(workflow).toContain(
			"actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1",
		);
		expect(workflow).not.toContain(
			"actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
		);
		expect(workflow).not.toContain(
			"actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020",
		);
	});

	it("uses locked offline-safe validation and synthetic runtime smoke tests", () => {
		expect(workflow).toContain("npm ci --ignore-scripts --no-audit --no-fund");
		expect(workflow).toContain("npm run test:run");
		expect(workflow).toContain("npm run typecheck");
		expect(workflow).toContain("npm run build");
		expect(workflow).toContain(
			"node --test scripts/tests/cloud-runtime-smoke.node-test.mjs",
		);
		expect(workflow).toContain("node scripts/cloud-runtime-smoke.mjs");
		expect(workflow).toContain("OPENSLOP_RUNTIME_SMOKE_MODE: synthetic");
		expect(workflow).toContain('NEXT_TELEMETRY_DISABLED: "1"');
		expect(workflow).not.toContain(
			"node node_modules/next/dist/bin/next start -H 127.0.0.1",
		);
		expect(workflow).not.toContain('kill -0 "$next_pid"');
		expect(workflow).not.toContain("synthetic-secret-cloud-first");
		expect(workflow).not.toContain("SUPABASE_SECRET_KEY:");
		expect(workflow).not.toContain("OPENAI_API_KEY:");
	});

	it("builds and smoke-tests the ARM64 Docker image without publishing it", () => {
		expect(workflow).toContain("docker build --platform linux/arm64");
		expect(workflow).toContain("docker image inspect");
		expect(workflow).toContain("openslop-cloud-first-smoke");
		expect(workflow).toContain("127.0.0.1:4320:3000");
		expect(workflow).toContain("docker run -d");
		expect(workflow).toContain("docker inspect --format '{{.State.ExitCode}}'");
		expect(workflow).toContain("docker logs --tail");
		expect(workflow).toContain("docker rm -f openslop-cloud-first-smoke");
		expect(workflow).not.toContain("docker push");
	});

	it("pins and probes the official ARM64 Codex CLI without authentication", () => {
		expect(workflow).toContain("codex-aarch64-unknown-linux-musl.tar.gz");
		expect(workflow).toContain(
			"29a507a2a3fd8f6cd94b96b762d281d299d15d7902dee6132d314b78cf9108eb",
		);
		expect(workflow).toContain('"app-server"');
		expect(workflow).toContain('"initialize"');
		expect(workflow).toContain("CODEX_HOME");
		expect(workflow).toContain("delete env[name]");
		expect(workflow).toContain("OPENAI_API_KEY");
		expect(workflow).toContain('file "$codex_path"');
	});

	it("runs bounded media fixtures inside the non-root production image", () => {
		expect(workflow).toContain("--user 1001:1001");
		expect(workflow).toContain("--cpus=2");
		expect(workflow).toContain("--memory=10g");
		expect(workflow).toContain("--pids-limit=256");
		expect(workflow).toContain("node /app/$script");
		expect(workflow).toContain("scripts/arm64-media-smoke.mjs");
		expect(workflow).toContain("scripts/arm64-remotion-smoke.mjs");
		expect(workflow).toContain("docker stats --no-stream");
	});

	it("runs the authenticated project render fixture inside the production image", () => {
		expect(workflow).toContain(
			"Run synthetic authenticated project render inside non-root ARM64 image",
		);
		expect(workflow).toContain(
			"lib/api/__tests__/project-render.integration.test.ts",
		);
		expect(workflow).toContain("OPENSLOP_RUN_PROJECT_RENDER=1");
		expect(workflow).toContain(
			"REMOTION_SERVE_URL=/tmp/openslop-project-render-bundle",
		);
		expect(workflow).toContain("openslop-cloud-first-project-render");
		expect(workflow).toContain("orphaned media process");
	});
});
