import { describe, expect, it, vi } from "vitest";
import { readProjectContext } from "../project-context";

const mockOwnsProject = vi.fn();
vi.mock("../projects", () => ({
	ownsProject: (...args: unknown[]) => mockOwnsProject(...args),
}));

const mockListProjectJobSummaries = vi.fn();
vi.mock("../project-jobs", () => ({
	listProjectJobSummaries: (...args: unknown[]) =>
		mockListProjectJobSummaries(...args),
}));

const maybeSingle = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
	createClient: async () => ({
		from: () => ({
			select: () => ({
				eq: () => ({ maybeSingle }),
			}),
		}),
	}),
}));

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";

const savedProject = {
	script:
		'--- Scene 1 ---\n<speech id="speech-1">Narration one</speech>\n<image id="image-1">Image prompt one https://secret.example/image</image>',
	store: {
		title: "Approved context project",
		videoSettings: {},
		scriptSettings: {},
		models: { image: { provider: "codex", model: "codex-imagegen" } },
		media: [
			{
				name: "reference.png",
				kind: "image",
				url: "https://private.example/reference.png",
				uploaded: true,
			},
		],
	},
	generation: {
		"image-1": {
			status: "idle",
			startedAt: null,
			result: null,
			error: null,
			resultInputs: {
				prompt: "Image prompt one",
				attributes: {},
				reads: {},
				dependencies: {},
			},
			connectorType: "image",
			pinned: false,
		},
	},
};

describe("readProjectContext", () => {
	it("reads and redacts the selected project through existing readers", async () => {
		mockOwnsProject.mockResolvedValue(true);
		maybeSingle.mockResolvedValue({ data: savedProject, error: null });
		mockListProjectJobSummaries.mockResolvedValue([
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

		const result = await readProjectContext(PROJECT_ID, "user-1");

		expect(result.projectId).toBe(PROJECT_ID);
		expect(result.title).toBe("Approved context project");
		expect(result.sceneCount).toBe(1);
		expect(result.scenes[0]).toMatchObject({
			id: "scene-1",
			narration: "Narration one",
			imagePrompts: [
				{ elementId: "image-1", prompt: "Image prompt one [REDACTED_URL]" },
			],
		});
		expect(result.media).toEqual([
			expect.objectContaining({
				name: "reference.png",
				kind: "image",
				hasAsset: true,
			}),
		]);
		expect(JSON.stringify(result)).not.toContain("private.example");
		expect(result.jobs).toHaveLength(1);
	});

	it("rejects a project that the authenticated user cannot own", async () => {
		mockOwnsProject.mockResolvedValue(false);

		await expect(readProjectContext(PROJECT_ID, "user-1")).rejects.toThrow(
			"Project not found",
		);
		expect(maybeSingle).not.toHaveBeenCalled();
	});

	it("rejects a missing saved row without exposing database details", async () => {
		mockOwnsProject.mockResolvedValue(true);
		maybeSingle.mockResolvedValue({ data: null, error: null });

		await expect(readProjectContext(PROJECT_ID, "user-1")).rejects.toThrow(
			"Project not found",
		);
	});
});
