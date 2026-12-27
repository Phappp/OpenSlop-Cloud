import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	normalizePinnedWorkflow,
	validateComfyApiWorkflow,
	validatePinnedWorkflowFiles,
	validateWorkflowAgainstObjectInfo,
} from "../workflow-validator";

const root = join(process.cwd(), "scripts", "vastai");

function readWorkflow(name: string) {
	return JSON.parse(readFileSync(join(root, name), "utf8")) as Record<
		string,
		{ class_type?: string; inputs?: Record<string, unknown> }
	>;
}

describe("pinned ComfyUI workflow validation", () => {
	it("validates the normalized Distilled FP8 T2I graph", () => {
		const workflow = normalizePinnedWorkflow(
			readWorkflow("flux2_t2i_api.json"),
			"t2i",
		);
		const result = validateComfyApiWorkflow(workflow, { kind: "t2i" });
		expect(result.valid).toBe(true);
		expect(result.referenceCount).toBe(0);
		expect(workflow["9"]?.inputs?.images).toEqual(["77:65", 0]);
		expect(workflow["77:63"]?.inputs?.cfg).toBe(1);
		expect(workflow["75:63"]).toBeUndefined();
	});

	it.each([1, 2, 3])(
		"normalizes exactly %s I2I reference(s)",
		(referenceCount) => {
			const workflow = normalizePinnedWorkflow(
				readWorkflow("flux2_i2i_api.json"),
				"i2i",
				referenceCount,
			);
			const result = validateComfyApiWorkflow(workflow, {
				kind: "i2i",
				referenceCount,
			});
			expect(result.valid).toBe(true);
			expect(result.referenceCount).toBe(referenceCount);
			expect(workflow["9"]?.inputs?.images).toEqual(["92:105", 0]);
		},
	);

	it("rejects the stale Base, GGUF and wrong loader filenames", () => {
		const workflow = normalizePinnedWorkflow(
			readWorkflow("flux2_t2i_api.json"),
			"t2i",
		);
		const loader = workflow["77:70"];
		expect(loader).toBeDefined();
		if (!loader)
			throw new Error(
				"normalized T2I workflow is missing its diffusion loader",
			);
		loader.inputs = {
			unet_name: "flux-2-klein-base-4b-fp8.safetensors",
			weight_dtype: "default",
		};
		const result = validateComfyApiWorkflow(workflow, { kind: "t2i" });
		expect(result.valid).toBe(false);
		expect(
			result.issues.some((issue) => issue.code === "wrong-model-file"),
		).toBe(true);
	});

	it("rejects dangling links and missing required inputs before rental", () => {
		const workflow = normalizePinnedWorkflow(
			readWorkflow("flux2_t2i_api.json"),
			"t2i",
		);
		const decode = workflow["77:65"];
		expect(decode).toBeDefined();
		if (!decode)
			throw new Error("normalized T2I workflow is missing its decoder");
		decode.inputs = { samples: ["missing-node", 0], vae: ["77:72", 0] };
		const result = validateComfyApiWorkflow(workflow, { kind: "t2i" });
		expect(result.issues.some((issue) => issue.code === "dangling-link")).toBe(
			true,
		);
	});

	it("validates every pinned workflow variant offline", () => {
		expect(validatePinnedWorkflowFiles(root)).toEqual([]);
	});

	it("fails preflight when the worker schema lacks a required node or input", () => {
		const workflow = normalizePinnedWorkflow(
			readWorkflow("flux2_t2i_api.json"),
			"t2i",
		);
		const save = workflow["9"];
		expect(save).toBeDefined();
		if (!save) throw new Error("normalized workflow is missing SaveImage");
		save.inputs = { filename_prefix: 123, images: ["77:65", 0] };
		const issues = validateWorkflowAgainstObjectInfo(workflow, {
			SaveImage: {
				input: { required: { filename_prefix: ["STRING"], images: ["IMAGE"] } },
			},
		});
		expect(
			issues.some((issue) => issue.code === "object-info-missing-class"),
		).toBe(true);
		expect(
			issues.some((issue) => issue.code === "object-info-input-type"),
		).toBe(true);
	});
});
