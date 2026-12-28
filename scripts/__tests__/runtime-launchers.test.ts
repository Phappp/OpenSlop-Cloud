import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const launchers = ["scripts/local.mjs", "scripts/local-production.mjs"];
const runtimeNames = [
	"OPENSLOP_RUNTIME_SUPABASE_URL",
	"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
	"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
	"OPENSLOP_RUNTIME_LOCAL_BUCKET",
	"OPENSLOP_RUNTIME_LOCAL_MODE",
	"OPENSLOP_RUNTIME_BLOB_URL",
];

describe("local launchers", () => {
	it.each(launchers)("passes the runtime configuration to %s", (path) => {
		const source = readFileSync(path, "utf8");
		for (const name of runtimeNames) expect(source).toContain(name);
	});

	it("selects the production Supabase stack by the current branch", () => {
		const source = readFileSync("scripts/local-production.mjs", "utf8");
		expect(source).toContain('"stack", "list", "--output-format", "json"');
		expect(source).toContain('"git", ["branch", "--show-current"]');
		expect(source).toContain("stack.branch_context === branchContext");
		expect(source).toContain("Ignoring OPENSLOP_SUPABASE_STACK_ID");
	});
});
