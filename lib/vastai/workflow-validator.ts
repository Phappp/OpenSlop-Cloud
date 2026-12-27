import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type ComfyApiNode = {
	class_type?: unknown;
	inputs?: Record<string, unknown>;
	_meta?: { title?: unknown };
};

export type ComfyApiWorkflow = Record<string, ComfyApiNode>;

export type WorkflowValidationIssue = {
	code: string;
	nodeId?: string;
	field?: string;
	message: string;
};

export type WorkflowValidationResult = {
	valid: boolean;
	issues: WorkflowValidationIssue[];
	nodeCount: number;
	referenceCount: number;
	workflowSha256: string;
};

export type WorkflowKind = "t2i" | "i2i";

export type ComfyObjectInfo = Record<
	string,
	{
		input?: {
			required?: Record<string, unknown>;
			optional?: Record<string, unknown>;
		};
	}
>;

const PINNED_MODEL_FILES = {
	diffusion: "flux-2-klein-4b-fp8.safetensors",
	textEncoder: "qwen_3_4b.safetensors",
	vae: "flux2-vae.safetensors",
} as const;

const KNOWN_CORE_NODES = new Set([
	"CFGGuider",
	"CLIPLoader",
	"CLIPTextEncode",
	"ConditioningZeroOut",
	"EmptyFlux2LatentImage",
	"Flux2Scheduler",
	"GetImageSize",
	"ImageScaleToTotalPixels",
	"KSamplerSelect",
	"LoadImage",
	"PrimitiveInt",
	"PrimitiveStringMultiline",
	"RandomNoise",
	"ReferenceLatent",
	"SamplerCustomAdvanced",
	"SaveImage",
	"UNETLoader",
	"VAEDecode",
	"VAEDecodeTiled",
	"VAEEncode",
	"VAELoader",
]);

const REQUIRED_INPUTS: Record<string, readonly string[]> = {
	CFGGuider: ["cfg", "model", "positive", "negative"],
	CLIPLoader: ["clip_name", "type", "device"],
	CLIPTextEncode: ["text", "clip"],
	ConditioningZeroOut: ["conditioning"],
	EmptyFlux2LatentImage: ["width", "height", "batch_size"],
	Flux2Scheduler: ["steps", "width", "height"],
	GetImageSize: ["image"],
	ImageScaleToTotalPixels: [
		"upscale_method",
		"megapixels",
		"resolution_steps",
		"image",
	],
	KSamplerSelect: ["sampler_name"],
	LoadImage: ["image"],
	PrimitiveInt: ["value"],
	PrimitiveStringMultiline: ["value"],
	RandomNoise: ["noise_seed"],
	ReferenceLatent: ["conditioning", "latent"],
	SamplerCustomAdvanced: [
		"noise",
		"guider",
		"sampler",
		"sigmas",
		"latent_image",
	],
	SaveImage: ["filename_prefix", "images"],
	UNETLoader: ["unet_name", "weight_dtype"],
	VAEDecode: ["samples", "vae"],
	VAEDecodeTiled: [
		"samples",
		"vae",
		"tile_size",
		"overlap",
		"temporal_size",
		"temporal_overlap",
	],
	VAEEncode: ["pixels", "vae"],
	VAELoader: ["vae_name"],
};

function hashWorkflow(workflow: ComfyApiWorkflow): string {
	return createHash("sha256").update(JSON.stringify(workflow)).digest("hex");
}

function isLink(value: unknown): value is [string, number] {
	return (
		Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === "string" &&
		Number.isInteger(value[1])
	);
}

function numericInput(
	workflow: ComfyApiWorkflow,
	nodeId: string,
	field: string,
	issues: WorkflowValidationIssue[],
	seen = new Set<string>(),
): number | null {
	const key = `${nodeId}.${field}`;
	if (seen.has(key)) {
		issues.push({
			code: "cyclic-link",
			nodeId,
			field,
			message: "Input link contains a cycle.",
		});
		return null;
	}
	seen.add(key);
	const value = workflow[nodeId]?.inputs?.[field];
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (!isLink(value)) return null;
	return numericInput(workflow, value[0], "value", issues, seen);
}

function connectionTarget(
	workflow: ComfyApiWorkflow,
	nodeId: string,
	field: string,
): string | null {
	const value = workflow[nodeId]?.inputs?.[field];
	return isLink(value) ? value[0] : null;
}

function collectReachable(
	workflow: ComfyApiWorkflow,
	roots: readonly string[],
): Set<string> {
	const reachable = new Set<string>();
	const visit = (nodeId: string) => {
		if (reachable.has(nodeId) || !workflow[nodeId]) return;
		reachable.add(nodeId);
		for (const value of Object.values(workflow[nodeId].inputs ?? {})) {
			if (isLink(value)) visit(value[0]);
		}
	};
	for (const root of roots) visit(root);
	return reachable;
}

/**
 * The UI-exported file contained multiple alternative graphs. ComfyUI's API
 * accepts a graph map, but keeping inactive alternatives made it impossible to
 * prove which Distilled graph was submitted. Select the intended output graph
 * and remove everything that is not reachable from SaveImage.
 */
export function normalizePinnedWorkflow(
	workflow: ComfyApiWorkflow,
	kind: WorkflowKind,
	referenceCount = kind === "i2i" ? 3 : 0,
	dimensions: { width?: number; height?: number } = {},
): ComfyApiWorkflow {
	const output = structuredClone(workflow);
	for (const node of Object.values(output)) {
		if (node.class_type === "VAEDecode" && node.inputs) {
			node.class_type = "VAEDecodeTiled";
			Object.assign(node.inputs, {
				tile_size: 512,
				overlap: 64,
				temporal_size: 64,
				temporal_overlap: 8,
			});
		}
	}
	const width = dimensions.width ?? 1024;
	const height = dimensions.height ?? 576;
	const save =
		output["9"] ??
		Object.entries(output).find(
			([, node]) => node.class_type === "SaveImage",
		)?.[1];
	if (!save?.inputs) return output;

	if (kind === "t2i" && output["77:65"]) save.inputs.images = ["77:65", 0];
	if (kind === "t2i") {
		if (output["77:68"]?.inputs) output["77:68"].inputs.value = width;
		if (output["77:69"]?.inputs) output["77:69"].inputs.value = height;
	}

	if (kind === "i2i" && output["92:105"] && output["92:103"]) {
		save.inputs.images = ["92:105", 0];
		if (output["92:102"]?.inputs) {
			output["92:102"].inputs.width = width;
			output["92:102"].inputs.height = height;
		}
		if (output["92:113"]?.inputs) {
			output["92:113"].inputs.width = width;
			output["92:113"].inputs.height = height;
		}
		const graph = output["92:103"];
		const targets =
			referenceCount <= 1
				? { positive: "92:112:117", negative: "92:112:115" }
				: referenceCount === 2
					? { positive: "92:84:120", negative: "92:84:118" }
					: { positive: "92:84:122", negative: "92:84:121" };
		graph.inputs = {
			...(graph.inputs ?? {}),
			positive: [targets.positive, 0],
			negative: [targets.negative, 0],
		};
	}

	const saveId =
		Object.entries(output).find(([, node]) => node === save)?.[0] ?? "9";
	const reachable = collectReachable(output, [saveId]);
	return Object.fromEntries(
		Object.entries(output).filter(([nodeId]) => reachable.has(nodeId)),
	);
}

export function validateComfyApiWorkflow(
	workflow: ComfyApiWorkflow,
	options: {
		kind: WorkflowKind;
		referenceCount?: number;
		width?: number;
		height?: number;
		steps?: number;
		batchSize?: number;
		requireInjectedReferences?: boolean;
	} = { kind: "t2i" },
): WorkflowValidationResult {
	const issues: WorkflowValidationIssue[] = [];
	const width = options.width ?? 1024;
	const height = options.height ?? 576;
	const steps = options.steps ?? 4;
	const batchSize = options.batchSize ?? 1;
	const entries = Object.entries(workflow);
	const ids = new Set(entries.map(([id]) => id));
	const references = entries.filter(
		([, node]) => node.class_type === "LoadImage",
	);

	if (entries.length === 0)
		issues.push({ code: "empty-workflow", message: "Workflow is empty." });
	for (const [nodeId, node] of entries) {
		if (typeof node.class_type !== "string" || !node.class_type) {
			issues.push({
				code: "missing-class-type",
				nodeId,
				message: "Node is missing class_type.",
			});
			continue;
		}
		if (!KNOWN_CORE_NODES.has(node.class_type))
			issues.push({
				code: "unknown-class-type",
				nodeId,
				message: `Unsupported or unpinned class_type ${node.class_type}.`,
			});
		if (
			!node.inputs ||
			typeof node.inputs !== "object" ||
			Array.isArray(node.inputs)
		) {
			issues.push({
				code: "missing-inputs",
				nodeId,
				message: "Node is missing its API inputs object.",
			});
			continue;
		}
		for (const field of REQUIRED_INPUTS[node.class_type] ?? []) {
			if (!(field in node.inputs))
				issues.push({
					code: "missing-input",
					nodeId,
					field,
					message: `Required input ${field} is missing.`,
				});
		}
		for (const [field, value] of Object.entries(node.inputs)) {
			if (!isLink(value)) continue;
			if (!ids.has(value[0]))
				issues.push({
					code: "dangling-link",
					nodeId,
					field,
					message: `Input ${field} points to missing node ${value[0]}.`,
				});
			if (value[1] < 0)
				issues.push({
					code: "invalid-output-index",
					nodeId,
					field,
					message: `Input ${field} has a negative output index.`,
				});
		}
		if (
			typeof node.class_type === "string" &&
			["UNETLoader", "CLIPLoader", "VAELoader"].includes(node.class_type)
		) {
			const modelValue =
				node.inputs.model_name ??
				node.inputs.unet_name ??
				node.inputs.clip_name ??
				node.inputs.vae_name;
			if (typeof modelValue !== "string")
				issues.push({
					code: "invalid-model-name",
					nodeId,
					message: "Model loader filename must be a string.",
				});
			else if (
				modelValue.includes("base") ||
				/q4|q5|gguf/i.test(modelValue) ||
				(node.class_type === "UNETLoader" &&
					modelValue !== PINNED_MODEL_FILES.diffusion) ||
				(node.class_type === "CLIPLoader" &&
					modelValue !== PINNED_MODEL_FILES.textEncoder) ||
				(node.class_type === "VAELoader" &&
					modelValue !== PINNED_MODEL_FILES.vae)
			)
				issues.push({
					code: "wrong-model-file",
					nodeId,
					field: "model",
					message: `Loader uses non-pinned Distilled FP8 file ${modelValue}.`,
				});
		}
		if (
			node.class_type === "LoadImage" &&
			options.requireInjectedReferences &&
			node.inputs.image === ""
		)
			issues.push({
				code: "reference-not-injected",
				nodeId,
				field: "image",
				message: "Reference image filename was not injected.",
			});
	}

	const saveNodes = entries.filter(
		([, node]) => node.class_type === "SaveImage",
	);
	if (saveNodes.length !== 1)
		issues.push({
			code: "save-image-count",
			message: `Expected exactly one SaveImage node, found ${saveNodes.length}.`,
		});
	const saveId = saveNodes[0]?.[0];
	if (saveId && !connectionTarget(workflow, saveId, "images"))
		issues.push({
			code: "save-image-unconnected",
			nodeId: saveId,
			field: "images",
			message: "SaveImage.images is not connected.",
		});

	if (options.kind === "t2i" && references.length !== 0)
		issues.push({
			code: "unexpected-references",
			message: "T2I workflow contains LoadImage reference nodes.",
		});
	if (
		options.kind === "i2i" &&
		options.referenceCount !== undefined &&
		references.length !== options.referenceCount
	)
		issues.push({
			code: "reference-count",
			message: `Expected ${options.referenceCount} reachable reference image(s), found ${references.length}.`,
		});
	if (options.kind === "i2i" && references.length === 0)
		issues.push({
			code: "missing-references",
			message: "I2I workflow has no LoadImage reference node.",
		});

	for (const [nodeId, node] of entries) {
		if (node.class_type === "Flux2Scheduler") {
			const actualSteps = node.inputs?.steps;
			if (actualSteps !== steps)
				issues.push({
					code: "steps-mismatch",
					nodeId,
					field: "steps",
					message: `Expected ${steps} steps, found ${String(actualSteps)}.`,
				});
			const actualWidth = numericInput(workflow, nodeId, "width", issues);
			const actualHeight = numericInput(workflow, nodeId, "height", issues);
			if (actualWidth !== null && actualWidth !== width)
				issues.push({
					code: "width-mismatch",
					nodeId,
					field: "width",
					message: `Expected width ${width}, found ${actualWidth}.`,
				});
			if (actualHeight !== null && actualHeight !== height)
				issues.push({
					code: "height-mismatch",
					nodeId,
					field: "height",
					message: `Expected height ${height}, found ${actualHeight}.`,
				});
		}
		if (node.class_type === "EmptyFlux2LatentImage") {
			const actualWidth = numericInput(workflow, nodeId, "width", issues);
			const actualHeight = numericInput(workflow, nodeId, "height", issues);
			const actualBatch = numericInput(workflow, nodeId, "batch_size", issues);
			if (actualWidth !== null && actualWidth !== width)
				issues.push({
					code: "latent-width-mismatch",
					nodeId,
					field: "width",
					message: `Expected latent width ${width}, found ${actualWidth}.`,
				});
			if (actualHeight !== null && actualHeight !== height)
				issues.push({
					code: "latent-height-mismatch",
					nodeId,
					field: "height",
					message: `Expected latent height ${height}, found ${actualHeight}.`,
				});
			if (actualBatch !== null && actualBatch !== batchSize)
				issues.push({
					code: "batch-size-mismatch",
					nodeId,
					field: "batch_size",
					message: `Expected batch size ${batchSize}, found ${actualBatch}.`,
				});
		}
	}

	if (options.kind === "i2i" && saveId) {
		const reachable = collectReachable(workflow, [saveId]);
		for (const [nodeId] of references) {
			if (!reachable.has(nodeId))
				issues.push({
					code: "unreachable-reference",
					nodeId,
					message: "Reference LoadImage is not connected to SaveImage output.",
				});
		}
	}

	return {
		valid: issues.length === 0,
		issues,
		nodeCount: entries.length,
		referenceCount: references.length,
		workflowSha256: hashWorkflow(workflow),
	};
}

/** Validate class names and required fields against the worker's /object_info. */
export function validateWorkflowAgainstObjectInfo(
	workflow: ComfyApiWorkflow,
	objectInfo: ComfyObjectInfo,
): WorkflowValidationIssue[] {
	const issues: WorkflowValidationIssue[] = [];
	const scalarTypeMatches = (value: unknown, expected: string): boolean => {
		if (isLink(value)) return true;
		if (expected === "INT")
			return typeof value === "number" && Number.isInteger(value);
		if (expected === "FLOAT")
			return typeof value === "number" && Number.isFinite(value);
		if (expected === "BOOLEAN") return typeof value === "boolean";
		if (expected === "STRING" || expected === "COMBO")
			return typeof value === "string";
		return true;
	};
	for (const [nodeId, node] of Object.entries(workflow)) {
		if (typeof node.class_type !== "string") continue;
		const schema = objectInfo[node.class_type];
		if (!schema) {
			issues.push({
				code: "object-info-missing-class",
				nodeId,
				message: `/object_info does not expose ${node.class_type}.`,
			});
			continue;
		}
		for (const field of Object.keys(schema.input?.required ?? {})) {
			if (!(field in (node.inputs ?? {})))
				issues.push({
					code: "object-info-missing-input",
					nodeId,
					field,
					message: `Worker schema requires ${node.class_type}.${field}.`,
				});
			const definition = schema.input?.required?.[field];
			const expected =
				Array.isArray(definition) && typeof definition[0] === "string"
					? definition[0]
					: typeof definition === "string"
						? definition
						: null;
			const actual = node.inputs?.[field];
			if (expected && !scalarTypeMatches(actual, expected))
				issues.push({
					code: "object-info-input-type",
					nodeId,
					field,
					message: `Worker schema expects ${node.class_type}.${field} to be ${expected}.`,
				});
		}
	}
	return issues;
}

export function validatePinnedWorkflowFiles(
	rootDirectory: string,
): WorkflowValidationIssue[] {
	const issues: WorkflowValidationIssue[] = [];
	const t2iPath = path.join(rootDirectory, "flux2_t2i_api.json");
	const i2iPath = path.join(rootDirectory, "flux2_i2i_api.json");
	if (!existsSync(t2iPath))
		issues.push({ code: "missing-workflow", message: `Missing ${t2iPath}.` });
	if (!existsSync(i2iPath))
		issues.push({ code: "missing-workflow", message: `Missing ${i2iPath}.` });
	if (!existsSync(t2iPath) || !existsSync(i2iPath)) return issues;
	try {
		const t2i = normalizePinnedWorkflow(
			JSON.parse(readFileSync(t2iPath, "utf8")) as ComfyApiWorkflow,
			"t2i",
		);
		const t2iResult = validateComfyApiWorkflow(t2i, { kind: "t2i" });
		issues.push(
			...t2iResult.issues.map((issue) => ({
				...issue,
				message: `T2I: ${issue.message}`,
			})),
		);
		for (const referenceCount of [1, 2, 3]) {
			const i2i = normalizePinnedWorkflow(
				JSON.parse(readFileSync(i2iPath, "utf8")) as ComfyApiWorkflow,
				"i2i",
				referenceCount,
			);
			const result = validateComfyApiWorkflow(i2i, {
				kind: "i2i",
				referenceCount,
				requireInjectedReferences: false,
			});
			issues.push(
				...result.issues.map((issue) => ({
					...issue,
					message: `I2I(${referenceCount}): ${issue.message}`,
				})),
			);
		}
	} catch (error) {
		issues.push({
			code: "workflow-parse",
			message: error instanceof Error ? error.message : String(error),
		});
	}
	return issues;
}
