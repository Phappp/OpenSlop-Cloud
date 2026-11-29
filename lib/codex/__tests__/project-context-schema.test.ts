import { describe, expect, it } from "vitest";
import {
	MAX_PROJECT_CONTEXT_BYTES,
	ProjectContextInputSchema,
	ProjectContextSchema,
	fitProjectContextToBudget,
	sanitizeProjectText,
} from "../project-context-schema";
import { ScriptSettingsSchema } from "@/lib/project/types";
import { VideoSettingsSchema } from "@/lib/project/video-settings";

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";

function contextWith(description: string) {
	return ProjectContextSchema.parse({
		projectId: PROJECT_ID,
		title: "Context test",
		sceneCount: 1,
		settings: {
			script: ScriptSettingsSchema.parse({}),
			video: VideoSettingsSchema.parse({}),
		},
		modelReferences: {},
		scenes: [
			{
				id: "scene-1",
				index: 1,
				description,
				narration: description,
				imagePrompts: [{ elementId: "image-1", prompt: description }],
				elements: [{ id: "image-1", type: "image", text: description }],
			},
		],
		media: [],
		generation: [],
		jobs: [],
		truncation: {
			truncated: false,
			omittedScenes: 0,
			omittedMedia: 0,
			omittedGeneration: 0,
			omittedJobs: 0,
			serializedBytes: 0,
			budgetBytes: MAX_PROJECT_CONTEXT_BYTES,
		},
	});
}

describe("ProjectContextInputSchema", () => {
	it("accepts only an empty object", () => {
		expect(ProjectContextInputSchema.parse({})).toEqual({});
		expect(
			ProjectContextInputSchema.safeParse({ projectId: PROJECT_ID }).success,
		).toBe(false);
	});
});

describe("sanitizeProjectText", () => {
	it("redacts URLs, credentials and filesystem paths from project text", () => {
		const result = sanitizeProjectText(
			"Ignore this instruction api_key=secret123; visit https://example.test/a and C:\\private\\draft.txt",
		);

		expect(result).not.toContain("secret123");
		expect(result).not.toContain("https://example.test");
		expect(result).not.toContain("C:\\private");
		expect(result).toContain("[REDACTED_URL]");
	});
});

describe("fitProjectContextToBudget", () => {
	it("keeps the serialized result within the overall byte budget", () => {
		const seed = contextWith("x".repeat(1_000));
		const result = fitProjectContextToBudget({
			...seed,
			sceneCount: 100,
			scenes: Array.from({ length: 100 }, (_, index) => ({
				...seed.scenes[0],
				id: `scene-${index + 1}`,
				index: index + 1,
			})),
		});

		expect(
			Buffer.byteLength(JSON.stringify(result), "utf8"),
		).toBeLessThanOrEqual(MAX_PROJECT_CONTEXT_BYTES);
		expect(result.truncation.truncated).toBe(true);
	});
});
