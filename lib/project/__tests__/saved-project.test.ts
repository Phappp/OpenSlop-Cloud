import { describe, expect, it } from "vitest";
import { normalizeSavedProjectUrls, parseSavedProject } from "../saved-project";

const snapshot = {
	status: "idle",
	result: null,
	error: null,
	resultInputs: null,
	connectorType: null,
	pinned: false,
};

describe("parseSavedProject", () => {
	it("types the JSON columns of a saved row", () => {
		const content = parseSavedProject({
			script: "<scene />",
			store: { videoSettings: { aspectRatio: "9:16" } },
			generation: { el1: snapshot },
		});

		expect(content.script).toBe("<scene />");
		expect(content.store.videoSettings.aspectRatio).toBe("9:16");
		expect(content.generation.el1).toEqual({ ...snapshot, startedAt: null });
	});

	it("normalizes legacy local asset URLs without changing the saved row", () => {
		const content = parseSavedProject({
			script:
				'<asset_references images="http://localhost:3000/last-signal/1.png" />',
			store: {
				media: [
					{
						name: "reference",
						kind: "image",
						url: "/assets/upload/user/reference.png",
					},
				],
			},
			generation: {
				el1: {
					...snapshot,
					result: {
						durationSec: 0,
						imageUrl: "/assets/image/codex/image-1/output.png",
					},
					resultInputs: {
						prompt: "prompt",
						attributes: {},
						reads: {
							"reference images":
								"http://localhost:3000/last-signal/2.png,http://localhost:3000/last-signal/3.png",
						},
						dependencies: {},
					},
				},
			},
		});

		const normalized = normalizeSavedProjectUrls(
			content,
			"http://127.0.0.1:29011/storage/v1/object/public/blob",
		);

		expect(normalized.script).toContain("/last-signal/1.png");
		expect(normalized.store.media[0].url).toBe(
			"http://127.0.0.1:29011/storage/v1/object/public/blob/assets/upload/user/reference.png",
		);
		expect(normalized.generation.el1.result?.imageUrl).toBe(
			"http://127.0.0.1:29011/storage/v1/object/public/blob/assets/image/codex/image-1/output.png",
		);
		expect(
			normalized.generation.el1.resultInputs?.reads["reference images"],
		).toBe("/last-signal/2.png,/last-signal/3.png");
		expect(content.generation.el1.result?.imageUrl).toBe(
			"/assets/image/codex/image-1/output.png",
		);
	});

	it("throws on a structurally wrong row", () => {
		expect(() =>
			parseSavedProject({ script: null, store: {}, generation: {} }),
		).toThrow();
		expect(() =>
			parseSavedProject({
				script: "",
				store: {},
				generation: { el1: { status: "done" } },
			}),
		).toThrow();
	});
});
