import sharp from "sharp";
import { referencedNames } from "@/lib/connectors/name-refs";
import { sceneReferences } from "@/lib/vastai/scene-references";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { BundleFile } from "@/lib/api/asset-bundle";
import {
	IMAGE_MIME_TYPES,
	type ImageFormat,
} from "@/lib/connectors/image/enums";
import type { ImageGenerateParams } from "@/lib/connectors/types";
import { ComfyUiClient } from "@/lib/vastai/comfyui";
import { ComfyWrapperClient } from "@/lib/vastai/comfy-wrapper";
import { VASTAI_PINNED_TEMPLATE } from "@/lib/vastai/deployment-template";
import { getActiveVastAiWorkerEndpoint } from "@/lib/vastai/worker-manager";
import {
	normalizePinnedWorkflow,
	validateComfyApiWorkflow,
	type ComfyApiNode,
} from "@/lib/vastai/workflow-validator";
import type { CodexJobScope } from "@/lib/workers/codex/worker";
import type { RawResult } from "../base";
import type { VendorParams } from "@/lib/connectors/models";
import type { ImageProvider } from "../types";

type VastAiImageResult = RawResult & {
	data: string;
	format: ImageFormat;
	references: Record<string, unknown>[];
	cleanup?: () => Promise<void>;
};
type WorkflowNode = ComfyApiNode;

function dataUri(value: string): { bytes: Buffer; type: string } | null {
	const match =
		/^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-z0-9+/=]+)$/i.exec(value);
	return match
		? { bytes: Buffer.from(match[2], "base64"), type: match[1] }
		: null;
}

async function resolveReferenceImage(
	value: string,
): Promise<{ bytes: Buffer; type: string }> {
	const inline = dataUri(value);
	if (inline) return inline;
	if (!/^https?:\/\//i.test(value))
		throw new Error("Vast.ai reference must be a data URI or HTTP(S) URL");
	const response = await fetch(value, { signal: AbortSignal.timeout(20000) });
	if (!response.ok)
		throw new Error(
			`Failed to fetch Vast.ai reference image (${response.status})`,
		);
	const type =
		response.headers.get("content-type")?.split(";", 1)[0]?.toLowerCase() ?? "";
	if (!["image/png", "image/jpeg", "image/jpg", "image/webp"].includes(type))
		throw new Error(
			`Vast.ai reference has unsupported content type: ${type || "unknown"}`,
		);
	return { bytes: Buffer.from(await response.arrayBuffer()), type };
}

function extensionForMime(mime: string): string {
	return mime === "image/jpeg" || mime === "image/jpg"
		? "jpg"
		: (mime.split("/")[1] ?? "png");
}

async function loadWorkflow(
	referenceCount: number,
): Promise<Record<string, WorkflowNode>> {
	const configured = process.env.VASTAI_COMFYUI_WORKFLOW_JSON?.trim();
	const explicit =
		referenceCount > 0
			? process.env.VASTAI_COMFYUI_I2I_WORKFLOW_JSON?.trim() || configured
			: process.env.VASTAI_COMFYUI_T2I_WORKFLOW_JSON?.trim() ||
				(configured
					? path.join(path.dirname(configured), "flux2_t2i_api.json")
					: undefined);
	const workflowPath =
		explicit ||
		path.join(
			process.cwd(),
			"scripts",
			"vastai",
			referenceCount > 0 ? "flux2_i2i_api.json" : "flux2_t2i_api.json",
		);
	return JSON.parse(await readFile(workflowPath, "utf8")) as Record<
		string,
		WorkflowNode
	>;
}

function patchWorkflow(
	workflow: Record<string, WorkflowNode>,
	params: VendorParams<ImageGenerateParams>,
	referenceCount: number,
): Record<string, WorkflowNode> {
	const output = structuredClone(workflow);
	let promptPatched = false;
	for (const node of Object.values(output)) {
		if (!node.inputs) continue;
		const title =
			typeof (node as { _meta?: { title?: unknown } })._meta?.title === "string"
				? (node as { _meta: { title: string } })._meta.title
				: "";
		if (
			!promptPatched &&
			node.class_type === "PrimitiveStringMultiline" &&
			typeof node.inputs.value === "string"
		) {
			node.inputs.value = params.prompt;
			promptPatched = true;
		}
		if (
			!promptPatched &&
			node.class_type === "CLIPTextEncode" &&
			typeof node.inputs.text === "string"
		) {
			node.inputs.text = params.prompt;
			promptPatched = true;
		}
		if (node.class_type === "PrimitiveInt" && /width/i.test(title))
			node.inputs.value = params.width ?? 1024;
		if (node.class_type === "PrimitiveInt" && /height/i.test(title))
			node.inputs.value = params.height ?? 576;
		if (
			node.class_type === "RandomNoise" &&
			typeof node.inputs.noise_seed === "number"
		)
			node.inputs.noise_seed = Math.floor(
				Math.random() * Number.MAX_SAFE_INTEGER,
			);
	}
	if (!promptPatched)
		throw new Error("Pinned ComfyUI workflow has no prompt input");
	const normalized = normalizePinnedWorkflow(
		output,
		referenceCount > 0 ? "i2i" : "t2i",
		referenceCount,
		{
			width: params.width ?? 1024,
			height: params.height ?? 576,
		},
	);
	const validation = validateComfyApiWorkflow(normalized, {
		kind: referenceCount > 0 ? "i2i" : "t2i",
		referenceCount: referenceCount > 0 ? referenceCount : undefined,
		width: params.width ?? 1024,
		height: params.height ?? 576,
		steps: 4,
		batchSize: 1,
		requireInjectedReferences: false,
	});
	if (!validation.valid) {
		throw new Error(
			`Pinned ComfyUI workflow validation failed: ${validation.issues.map((issue) => `${issue.code}${issue.nodeId ? `@${issue.nodeId}` : ""}: ${issue.message}`).join(" | ")}`,
		);
	}
	return normalized;
}

const slots = ["76", "81", "83"];
export async function prepareFlux(params: VendorParams<ImageGenerateParams>) {
	const { urls, prompt, bindings } = sceneReferences(params);
	if (
		!urls.length &&
		(params.referenceImages?.length || params.characterAssets?.length)
	)
		throw new Error(
			"Không có tham chiếu phù hợp. Chọn lại ảnh hoặc xóa tham chiếu để tạo T2I.",
		);
	for (const tag of referencedNames(params.prompt)) {
		if (!bindings.some((b) => b.id === tag))
			throw new Error("Thiếu hoặc vượt giới hạn ảnh tham chiếu: " + tag);
	}
	const workflow = patchWorkflow(
		await loadWorkflow(urls.length),
		{ ...params, prompt, width: 1024, height: 576 },
		urls.length,
	);
	const inputs = [];
	for (const [index, url] of urls.entries()) {
		const nodeId = slots[index];
		if (workflow[nodeId]?.class_type !== "LoadImage")
			throw new Error("Invalid FLUX slot " + nodeId);
		const decoded = await resolveReferenceImage(url);
		await sharp(decoded.bytes, { limitInputPixels: 40000000 }).stats();
		inputs.push({
			...decoded,
			audit: {
				...bindings[index],
				nodeId,
				path: url.startsWith("data:") ? "inline" : new URL(url).pathname,
				sha256: createHash("sha256").update(decoded.bytes).digest("hex"),
			},
		});
	}
	if (new Set(inputs.map((i) => i.audit.sha256)).size !== inputs.length)
		throw new Error(
			"Hai vị trí tham chiếu dùng cùng một ảnh. Kiểm tra lại các tài sản.",
		);
	// Validate the full graph before the worker lease, without mutating the
	// template that will later receive the actual ComfyUI upload receipts.
	injectFlux(
		structuredClone(workflow),
		inputs.map((i) => "check-" + i.audit.nodeId + ".png"),
	);
	return { workflow, inputs };
}

export function confirmedUpload(receipt: unknown, requested: string) {
	const r = receipt as {
		name?: unknown;
		filename?: unknown;
		type?: unknown;
		subfolder?: unknown;
	} | null;
	if (
		!r ||
		(r.name ?? r.filename) !== requested ||
		(r.filename !== undefined && r.filename !== requested) ||
		(r.type !== undefined && r.type !== "input") ||
		(r.subfolder !== undefined && r.subfolder !== "")
	)
		throw new Error("ComfyUI không xác nhận đúng ảnh tham chiếu đã tải lên.");
	return requested;
}

export function injectFlux(
	workflow: Record<string, WorkflowNode>,
	names: string[],
) {
	if (
		names.length !==
			Object.values(workflow).filter((n) => n.class_type === "LoadImage")
				.length ||
		new Set(names).size !== names.length
	)
		throw new Error("Missing or duplicate FLUX reference upload");
	names.forEach((name, i) => {
		if (!name || /[\\/]/.test(name))
			throw new Error("Invalid ComfyUI upload name");
		const node = workflow[slots[i]];
		if (node?.class_type !== "LoadImage" || !node.inputs)
			throw new Error("Missing pinned LoadImage");
		node.inputs.image = name;
	});
	const check = validateComfyApiWorkflow(workflow, {
		kind: names.length ? "i2i" : "t2i",
		referenceCount: names.length || undefined,
		requireInjectedReferences: true,
	});
	if (!check.valid) throw new Error(JSON.stringify(check.issues));
}

export class VastAiImage implements ImageProvider {
	readonly blobConfig = { type: "image", provider: "vastai" };
	private readonly model: string;

	private readonly scope?: CodexJobScope;

	constructor(model: string, scope?: CodexJobScope) {
		// Connector picks use the catalog label, while the deployment manifest
		// uses the vendor model id. Accept both so persisted project elements
		// remain compatible with the pinned Distilled FP8 worker.
		if (
			model !== VASTAI_PINNED_TEMPLATE.model &&
			model !== "FLUX.2 Klein 4B Distilled"
		)
			throw new Error(`Unsupported Vast.ai image model "${model}"`);
		this.model = VASTAI_PINNED_TEMPLATE.model;
		this.scope = scope;
	}

	async validate() {
		try {
			const baseUrl = this.scope?.userId
				? getActiveVastAiWorkerEndpoint(this.scope.userId)
				: process.env.VASTAI_COMFYUI_BASE_URL?.trim();
			if (!baseUrl) throw new Error("No active Vast.ai worker");
			await new ComfyWrapperClient(baseUrl, { directComfy: true }).health();
			return { ok: true } as const;
		} catch (error) {
			return {
				ok: false,
				error:
					error instanceof Error
						? error.message
						: "Vast.ai health check failed",
			} as const;
		}
	}

	async generate(params: VendorParams<ImageGenerateParams>) {
		const raw = await this._generate(params);
		const { AssetBundle } = await import("@/lib/api/asset-bundle");
		const bytes = Buffer.from(raw.data, "base64");
		const files: BundleFile[] = [
			{
				key: "image",
				filename: `output.${raw.format}`,
				data: bytes,
				contentType: IMAGE_MIME_TYPES[raw.format],
			},
		];
		const output = await AssetBundle.upload(
			"image",
			"vastai",
			files,
			{
				model: this.model,
				workflow: "pinned-flux2-klein",
				references: raw.references,
				sha256: createHash("sha256").update(bytes).digest("hex"),
				sizeBytes: bytes.byteLength,
			},
			{ id: this.scope?.jobId },
		);
		await raw.cleanup?.();
		return {
			output,
			costUsd: raw.costUsd,
		};
	}

	private async _generate(
		params: VendorParams<ImageGenerateParams>,
	): Promise<VastAiImageResult> {
		const baseUrl = this.scope?.userId
			? getActiveVastAiWorkerEndpoint(this.scope.userId)
			: process.env.VASTAI_COMFYUI_BASE_URL?.trim();
		if (!baseUrl)
			throw new Error("No active Vast.ai worker endpoint is available");
		const comfy = new ComfyUiClient(baseUrl);
		const { workflow, inputs } = await prepareFlux(params);
		const uploadedNames: string[] = [];
		for (const [index, decoded] of inputs.entries()) {
			const requested = `reference-${index + 1}-${randomUUID()}.${extensionForMime(decoded.type)}`;
			const uploaded = await comfy.uploadImage(
				new Blob([Uint8Array.from(decoded.bytes)], { type: decoded.type }),
				requested,
				{ overwrite: false, type: "input" },
			);
			uploadedNames.push(confirmedUpload(uploaded, requested));
		}
		injectFlux(workflow, uploadedNames);
		const result = await new ComfyWrapperClient(baseUrl, {
			directComfy: true,
		}).generateSync(workflow, {
			requestId: this.scope?.jobId,
		});
		const output = result.output?.[0];
		if (!output?.filename)
			throw new Error("Vast.ai generation returned no image output");
		const bytes = await comfy.viewImage({
			filename: output.filename,
			subfolder: output.subfolder,
			type: output.type,
		});
		const image = sharp(Buffer.from(bytes));
		const info = await image.metadata();
		if (info.width !== 1024 || info.height !== 576 || info.format !== "png")
			throw new Error("QC failed: expected 1024x576 PNG");
		const stats = await image.stats();
		if (stats.channels.slice(0, 3).every((c) => c.stdev < 1))
			throw new Error("QC failed: blank frame");
		return {
			references: inputs.map(({ audit }, i) => ({
				...audit,
				filename: uploadedNames[i],
			})),
			data: Buffer.from(bytes).toString("base64"),
			format: "png",
			costUsd: 0,
			cleanup: async () => {
				await Promise.all([
					...uploadedNames.map((filename) =>
						comfy
							.deleteImage({ filename, type: "input" })
							.catch(() => undefined),
					),
					comfy
						.deleteImage({
							filename: output.filename,
							subfolder: output.subfolder,
							type: output.type,
						})
						.catch(() => undefined),
				]);
			},
		};
	}
}
