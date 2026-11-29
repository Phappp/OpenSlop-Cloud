import { describe, expect, it, vi } from "vitest";
import { listProjectJobSummaries } from "../project-jobs";

type Answer = { data: unknown; error: { message: string } | null };

const table = {
	answer: { data: [], error: null } as Answer,
	select: vi.fn(() => table),
	eq: vi.fn(() => table),
	in: vi.fn(() => table),
	order: vi.fn(() => table),
	then: (resolve: (answer: Answer) => void) => resolve(table.answer),
};

vi.mock("@/lib/supabase/server", () => ({
	createClient: async () => ({ from: () => table }),
}));

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";

describe("listProjectJobSummaries", () => {
	it("filters by both authenticated owner and selected project", async () => {
		table.answer = {
			data: [
				{
					id: "00000000-0000-4000-8000-000000000010",
					connector_type: "image",
					status: "completed",
					result: { imageUrl: "https://private.example/result.png" },
					error: null,
					created_at: "2026-11-29T00:00:00.000Z",
					updated_at: "2026-11-29T00:00:01.000Z",
				},
			],
			error: null,
		};

		await expect(
			listProjectJobSummaries("user-1", PROJECT_ID),
		).resolves.toEqual([
			{
				id: "00000000-0000-4000-8000-000000000010",
				connectorType: "image",
				status: "completed",
				resultAvailable: true,
				error: null,
				createdAt: "2026-11-29T00:00:00.000Z",
				updatedAt: "2026-11-29T00:00:01.000Z",
			},
		]);
		expect(table.eq).toHaveBeenCalledWith("user_id", "user-1");
		expect(table.eq).toHaveBeenCalledWith("project_id", PROJECT_ID);
	});

	it("does not expose request, result URLs, cost, or service credentials", async () => {
		table.answer = {
			data: [
				{
					id: "00000000-0000-4000-8000-000000000011",
					connector_type: "image",
					status: "failed",
					result: null,
					error: "provider failed",
					created_at: "2026-11-29T00:00:00.000Z",
					updated_at: "2026-11-29T00:00:01.000Z",
				},
			],
			error: null,
		};

		const result = await listProjectJobSummaries("user-1", PROJECT_ID);
		expect(JSON.stringify(result)).not.toMatch(
			/url|request|secret|token|cost/i,
		);
	});

	it("reports an authenticated read failure without returning row data", async () => {
		table.answer = { data: null, error: { message: "db down" } };

		await expect(listProjectJobSummaries("user-1", PROJECT_ID)).rejects.toThrow(
			"Failed to load project jobs: db down",
		);
	});
});
