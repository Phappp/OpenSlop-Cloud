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
});
