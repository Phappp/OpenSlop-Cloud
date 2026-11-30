import { describe, expect, it, vi } from "vitest";

const { providerForPick } = vi.hoisted(() => ({ providerForPick: vi.fn() }));
vi.mock("@/lib/api/route-families", () => ({ providerForPick }));

const { providerForJob } = await import("../base");

describe("providerForJob", () => {
	it("passes server-owned project scope to a Codex job provider", async () => {
		const request = {
			provider: "codex",
			model: "Codex ImageGen",
			prompt: "Generate",
		} as const;
		const job = {
			id: "job-1",
			user_id: "user-1",
			project_id: "project-1",
			connector_type: "image",
			request,
		} as const;

		await providerForJob("image", job);

		expect(providerForPick).toHaveBeenCalledWith("user-1", "image", request, {
			jobId: "job-1",
			userId: "user-1",
			projectId: "project-1",
		});
	});
});
