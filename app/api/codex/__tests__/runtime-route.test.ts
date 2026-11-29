import { describe, expect, it } from "vitest";

const runtimeBaseUrl = process.env.OPENSLOP_RUNTIME_URL ?? "http://[::1]:3001";

const runtimeDescribe =
	process.env.RUN_OPENSLOP_RUNTIME_TEST === "1" ? describe : describe.skip;

runtimeDescribe("Codex route initialization in the real Next runtime", () => {
	it("reaches the auth boundary instead of failing during route initialization", async () => {
		const response = await fetch(`${runtimeBaseUrl}/api/codex/image`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		});

		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: "Unauthorized" });
	});

	it("keeps nonexistent job polling at the auth boundary", async () => {
		const response = await fetch(
			`${runtimeBaseUrl}/api/codex/image/00000000-0000-0000-0000-000000000000`,
		);

		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: "Unauthorized" });
	});
});
