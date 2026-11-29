import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
	".github/workflows/openslop-cloud-build.yml",
	"utf8",
);
const packagingHelper = readFileSync(
	"scripts/cloud-artifact-packaging.ps1",
	"utf8",
);

describe("Windows cloud workflow", () => {
	it("keeps the approved one-job Windows build constraints", () => {
		expect(workflow).toContain("runs-on: windows-2025");
		expect(workflow).toContain("timeout-minutes: 45");
		expect(workflow).toContain("workflow_dispatch:");
		expect(workflow).toContain(
			"actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683",
		);
		expect(workflow).toContain(
			"actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020",
		);
	});

	it("does not require real public Supabase values at build time", () => {
		expect(workflow).not.toContain("NEXT_PUBLIC_SUPABASE_URL: ${{ vars.");
		expect(workflow).not.toContain("NEXT_PUBLIC_BLOB_URL: ${{ vars.");
		expect(workflow).toContain("OPENSLOP_RUNTIME_SUPABASE_URL");
	});

	it("uses explicit ZIP creation and keeps the artifact gate", () => {
		expect(workflow).toContain("scripts/cloud-artifact-packaging.ps1");
		expect(workflow).toContain(
			"scripts/tests/extracted-runtime-diagnostics.test.ps1",
		);
		expect(packagingHelper).toContain("ZipFile]::CreateFromDirectory");
		expect(packagingHelper).toContain("Get-OpenSlopInventory");
		expect(packagingHelper).toContain("Get-OpenSlopZipFileEntries");
		expect(workflow).not.toContain("Compress-Archive");
		expect(packagingHelper).not.toContain("Compress-Archive");
		expect(workflow).toContain(".next/BUILD_ID");
		expect(packagingHelper).toContain(".next/cache");
		expect(packagingHelper).toContain(".next/dev");
		expect(workflow).toContain("retention-days: 1");
		expect(workflow).toContain("-MaxPayloadBytes 100MB");
		expect(packagingHelper).toContain('"lib/blob.ts"');
	});

	it("keeps packaging metadata and summary timing isolated", () => {
		expect(workflow).toContain("Capture workflow start time");
		expect(workflow).toContain("steps.workflow_start.outputs.started_at");
		expect(workflow).not.toContain("github.run_started_at");
		expect(workflow).toContain("-PublishGitHubEnvironment");
		expect(packagingHelper).toContain("function Get-OpenSlopDurationSeconds");
		expect(packagingHelper).toContain("if ($PublishGitHubEnvironment)");
	});

	it("keeps reparse handling deny-by-default and collision-safe", () => {
		expect(packagingHelper).toContain("function Resolve-OpenSlopReparseTarget");
		expect(packagingHelper).toContain("Test-OpenSlopPathWithin");
		expect(packagingHelper).toContain("Cyclic reparse point detected");
		expect(packagingHelper).toContain("Duplicate destination collision");
	});

	it("validates and smoke-tests the extracted artifact before upload", () => {
		expect(workflow).toContain("Extract and smoke-test verified artifact");
		expect(workflow).toContain("Get-OpenSlopInventory");
		expect(workflow).toContain("Get-OpenSlopStreamSha256");
		expect(workflow).toContain("NODE_PATH");
		expect(workflow).toContain("WorkingDirectory $extractRoot");
		expect(workflow).toContain("Extracted artifact BUILD_ID");
		expect(workflow).toContain("steps.extracted_smoke.outcome");
		expect(workflow).toContain("cloud-extracted-runtime-diagnostics.ps1");
		expect(workflow).toContain("OPENSLOP_EXTRACTED_SECURITY_VALIDATION");
		expect(workflow).toContain("VERIFIED_PRODUCTION");
		expect(workflow).toContain("DIAGNOSTIC_CANDIDATE_NOT_FOR_DEPLOYMENT");
		expect(workflow).toContain("deploymentAllowed = $false");
		expect(workflow).toContain("openslop-artifact-classification.json");
		expect(workflow).toContain("openslop-extracted-runtime-diagnostics.md");
		expect(workflow).toContain(
			"always() && inputs.upload_artifact == true && inputs.free_storage_checked == true && steps.package.outcome == 'success'",
		);
		expect(workflow).toContain(
			"env.OPENSLOP_EXTRACTED_SECURITY_VALIDATION == 'PASS'",
		);
		expect(workflow).toContain("steps.classify_artifact.outcome == 'success'");
	});
});
