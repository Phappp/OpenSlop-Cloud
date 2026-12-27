import { mkdtemp, readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { ImageGenerateParams } from "@/lib/connectors/types";
import type { VendorParams } from "@/lib/connectors/models";
import type { BundleFile } from "@/lib/api/asset-bundle";
import {
	IMAGE_MIME_TYPES,
	type ImageFormat,
} from "@/lib/connectors/image/enums";
import { codexHome } from "./cli";
import { readCodexStatus, type CodexStatus } from "./status";
import {
	runCodexImageGeneration,
	type CodexImageRunOptions,
	type CodexImageRunResult,
} from "./runner";
import { runCodexWorker, type CodexJobScope } from "@/lib/workers/codex/worker";
import { BaseProvider, type RawResult } from "@/lib/providers/base";
import type { ImageProvider } from "@/lib/providers/types";

type CodexRunResult = CodexImageRunResult & { data?: Buffer };
type CodexRunner = (options: CodexImageRunOptions) => Promise<CodexRunResult>;
type RawCodexImage = {
	data: Buffer;
	format: ImageFormat;
} & RawResult;

const formatFor = (format: CodexImageRunResult["format"]): ImageFormat =>
	format === "jpeg" ? "jpg" : format;

export class CodexImage
	extends BaseProvider<VendorParams<ImageGenerateParams>, RawCodexImage>
	implements ImageProvider
{
	protected readonly blobConfig = { type: "image", provider: "codex" };

	constructor(
		private readonly getStatus: () => Promise<CodexStatus> = readCodexStatus,
		private readonly run: CodexRunner = runCodexImageGeneration,
		private readonly workerScope?: CodexJobScope,
	) {
		super();
	}

	async validate() {
		const status = await this.getStatus();
		if (!status.installed)
			return { ok: false as const, error: "Codex CLI is not installed" };
		if (!status.authenticated)
			return { ok: false as const, error: "Codex CLI is not authenticated" };
		if (!status.imageGeneration)
			return {
				ok: false as const,
				error: "Codex image_generation is not enabled",
			};
		return { ok: true as const };
	}

	protected toFiles(result: RawCodexImage): BundleFile[] {
		return [
			{
				key: "image",
				filename: `output.${result.format}`,
				data: result.data,
				contentType: IMAGE_MIME_TYPES[result.format],
			},
		];
	}

	protected async _generate(
		params: VendorParams<ImageGenerateParams>,
	): Promise<RawCodexImage> {
		if (params.model !== "codex-imagegen")
			throw new Error(`Codex has no image model "${params.model}"`);
		const temporaryDirectory = await mkdtemp(
			path.join(os.tmpdir(), "openslop-codex-image-"),
		);
		const destination = path.join(temporaryDirectory, "output.png");
		const workerJobId = randomUUID();
		const requestedAspectRatio =
			params.width && params.height
				? `${params.width}:${params.height}`
				: undefined;
		try {
			const scope = this.workerScope;
			const run: CodexRunner = scope
				? (options: CodexImageRunOptions) =>
						runCodexWorker(
							{ operation: "image", job: scope, ...options },
							{ runImage: this.run },
						).then((result) => {
							if (result.operation !== "image")
								throw new Error(
									"Codex image worker returned the wrong operation",
								);
							return result;
						})
				: this.run;
			const result = await run({
				cwd: process.cwd(),
				prompt:
					params.referenceImages?.length || params.characterAssets?.length
						? `${params.prompt}\nReference handling: use the named asset descriptions and continuity constraints in the prompt. This local Codex mode does not attach external reference bytes.`
						: params.prompt,
				sourceRoot: path.join(codexHome(), "generated_images"),
				destination,
				generationMode: params.generationMode,
				panelCount: params.panelCount,
				panelRows: params.panelRows,
				panelColumns: params.panelColumns,
				...(requestedAspectRatio && { aspectRatio: requestedAspectRatio }),
			});
			const data = result.data ?? (await readFile(result.destination));
			const format = formatFor(result.format);
			return {
				data,
				format,
				costUsd: 0,
				metadata: {
					workerJobId,
					provider: "codex",
					model: params.model,
					prompt: params.prompt,
					requestedAspectRatio,
					generationMode: params.generationMode ?? "single",
					panelCount: params.panelCount,
					panelRows: params.panelRows,
					panelColumns: params.panelColumns,
					referenceBytesAttached: false,
					threadId: result.threadId,
					executionId: result.executionId,
					bytes: result.bytes,
					width: result.width,
					height: result.height,
					sha256: result.sha256,
					createdAt: new Date().toISOString(),
					warnings: result.warnings,
				},
			};
		} finally {
			await rm(temporaryDirectory, { recursive: true, force: true });
		}
	}
}
