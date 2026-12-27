import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { withSession } from "@/lib/api/with-auth";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { withOwnedProject } from "@/lib/api/with-owned-project";
import { AssetBundle } from "@/lib/api/asset-bundle";
import { createJob, loadJobForProcessing, updateJob } from "@/lib/api/jobs";
import { processQueuedJob } from "@/lib/api/process-job";
import { VASTAI_BENCHMARK_MANIFEST } from "@/lib/vastai/benchmark";
import { VASTAI_PINNED_TEMPLATE } from "@/lib/vastai/deployment-template";
import {
	cleanupVastAiWorker,
	getActiveVastAiWorkerTelemetry,
} from "@/lib/vastai/worker-manager";
import { sha256Bytes } from "@/lib/vastai/quality-control";
import { VastAiCli } from "@/lib/vastai/cli";

const imageReference = z
	.string()
	.refine(
		(value) =>
			/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(value) ||
			AssetBundle.holds(value),
		{
			message:
				"Calibration references must be data URIs or images from the local asset store.",
		},
	);

const CalibrationSchema = z.object({
	projectId: z.guid(),
	confirmCalibration: z.literal(true),
	remainingBudgetUsd: z.number().positive().max(0.388).default(0.388),
	basePrompt: z
		.string()
		.min(1)
		.default(
			"2D stickman storytelling animation, round-headed stickman, black ink outlines, flat colors, light cel shading, coherent character and environment, cinematic 16:9 composition",
		),
	referenceImages: z.array(imageReference).length(3),
	scenePreview: z
		.object({
			protagonist: imageReference,
			prompts: z.array(z.string().min(1)).min(1).max(3),
		})
		.optional(),
});

const CALIBRATION_GROUPS = [
	{ id: "text-to-image", label: "Text-to-Image", referenceCount: 0 },
	{ id: "one-reference", label: "1 reference", referenceCount: 1 },
	{ id: "two-references", label: "2 references", referenceCount: 2 },
	{ id: "three-references", label: "3 references", referenceCount: 3 },
] as const;

type CalibrationJob = {
	id: string;
	group: (typeof CALIBRATION_GROUPS)[number]["id"];
	label: string;
};

function progressiveCalibrationOrder(jobs: readonly CalibrationJob[]): {
	orderedJobs: CalibrationJob[];
	smokeJobIds: Set<string>;
} {
	const smoke = CALIBRATION_GROUPS.map((group) =>
		jobs.find((job) => job.group === group.id),
	).filter((job): job is CalibrationJob => job !== undefined);
	return {
		orderedJobs: [
			...smoke,
			...jobs.filter(
				(job) => !smoke.some((smokeJob) => smokeJob.id === job.id),
			),
		],
		smokeJobIds: new Set(smoke.map((job) => job.id)),
	};
}

function isWorkerLifecycleFailure(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /Vast\.ai|ComfyUI|SCP upload|bootstrap|deployment|checksum|worker|no calibration offer|instance type/i.test(
		message,
	);
}

function failureDetails(error: unknown): unknown {
	if (!error || typeof error !== "object") return undefined;
	const details = (error as { details?: unknown }).details;
	return details === undefined ? undefined : details;
}

function isImageDataUri(value: string): boolean {
	return /^data:image\/(?:png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(value);
}

async function imageBytes(value: string): Promise<Buffer> {
	if (isImageDataUri(value))
		return Buffer.from(value.split(",", 2)[1], "base64");
	const response = await fetch(value);
	if (!response.ok)
		throw new Error(
			`Failed to read calibration reference (${response.status})`,
		);
	return Buffer.from(await response.arrayBuffer());
}

async function workflowChecksum(file: string): Promise<string> {
	return createHash("sha256")
		.update(await readFile(file))
		.digest("hex");
}

async function buildContactSheet(images: readonly Buffer[]): Promise<Buffer> {
	const cellWidth = 320;
	const cellHeight = 180;
	const columns = 4;
	const rows = Math.max(1, Math.ceil(images.length / columns));
	const tiles = await Promise.all(
		images.map((image) =>
			sharp(image)
				.resize(cellWidth, cellHeight, { fit: "cover" })
				.png()
				.toBuffer(),
		),
	);
	return sharp({
		create: {
			width: cellWidth * columns,
			height: cellHeight * rows,
			channels: 4,
			background: { r: 28, g: 28, b: 34, alpha: 1 },
		},
	})
		.composite(
			tiles.map((input, index) => ({
				input,
				left: (index % columns) * cellWidth,
				top: Math.floor(index / columns) * cellHeight,
			})),
		)
		.png()
		.toBuffer();
}

/** Returns the real benchmark manifest; no synthetic measurements are emitted. */
export async function GET() {
	return withSession("Vast.ai benchmark manifest", async () =>
		NextResponse.json(VASTAI_BENCHMARK_MANIFEST),
	);
}

/**
 * One explicitly confirmed first-run calibration. It uses the normal jobs and
 * provider path, but only the calibration worker gate may bypass the missing
 * Distilled runtime benchmark. Production rental remains benchmark-gated.
 */
export const POST = createSessionRouteHandler({
	schema: CalibrationSchema,
	label: "Vast.ai first-run calibration",
	handle: withOwnedProject(async ({ user, input }) => {
		const referenceBytes = await Promise.all(
			input.referenceImages.map(imageBytes),
		);
		const calibrationId = `calibration-${Date.now()}-${user.id.slice(0, 8)}`;
		const jobs: CalibrationJob[] = [];
		for (const group of CALIBRATION_GROUPS) {
			if (input.scenePreview && group.referenceCount !== 2) continue;
			for (
				let index = 0;
				index < (input.scenePreview?.prompts.length ?? 10);
				index += 1
			) {
				const created = await createJob({
					userId: user.id,
					projectId: input.projectId,
					connectorType: "image",
					request: {
						provider: "vastai",
						model: "FLUX.2 Klein 4B Distilled",
						prompt: input.scenePreview
							? input.scenePreview.prompts[index] + " " + input.basePrompt
							: `${input.basePrompt}. Calibration case: ${group.label}. Shot ${index + 1}/10.`,
						width: 1024,
						height: 576,
						format: "png",
						...(input.scenePreview
							? {
									characterAssets: [
										{
											name: "Protagonist",
											avatarUrl: input.scenePreview.protagonist,
										},
									],
									referenceImages: [input.referenceImages[index]],
								}
							: group.referenceCount > 0
								? {
										referenceImages: input.referenceImages.slice(
											0,
											group.referenceCount,
										),
									}
								: {}),
					},
				});
				jobs.push({ id: created.id, group: group.id, label: group.label });
			}
		}
		const { orderedJobs, smokeJobIds } = progressiveCalibrationOrder(jobs);
		const smokeStages: Array<{
			jobId: string;
			group: string;
			status: "pending" | "succeeded" | "failed";
			error?: string;
		}> = orderedJobs
			.filter((job) => smokeJobIds.has(job.id))
			.map((job) => ({ jobId: job.id, group: job.group, status: "pending" }));

		const startedAt = Date.now();
		const durations: number[] = [];
		const successfulImages: Array<{
			group: string;
			bytes: Buffer;
			sha256: string;
			url: string;
		}> = [];
		const failures: Array<{
			jobId: string;
			group: string;
			error: string;
			details?: unknown;
		}> = [];
		let firstImageSeconds: number | null = null;
		let peakGpuMiB: number | null = null;
		let peakRamBytes: number | null = null;
		let peakDiskBytes: number | null = null;
		let telemetrySnapshot: ReturnType<typeof getActiveVastAiWorkerTelemetry> =
			null;
		let abortReason: string | null = null;
		try {
			for (const job of orderedJobs) {
				if (Date.now() - startedAt >= 60 * 60_000) {
					abortReason = "Calibration time limit";
					break;
				}
				const jobStarted = Date.now();
				try {
					await processQueuedJob(job.id, undefined, {
						vastAiWorkerMode: "calibration",
						calibrationAuthorized: true,
						calibrationTargetMinutes: input.scenePreview ? 20 : 60,
						// Conservative pre-rental reserve for the repeated 1–3 reference uploads.
						calibrationReferenceUploadGb: 0.5,
						calibrationBudgetUsd: input.remainingBudgetUsd,
					});
					const completed = await loadJobForProcessing(job.id);
					if (!completed?.result)
						throw new Error(
							"Calibration job completed without an asset bundle",
						);
					const bundle = AssetBundle.fromResponse(completed.result);
					const url = bundle.resolve("image");
					const response = await fetch(url);
					if (!response.ok) throw new Error("Local image download failed");
					const bytes = Buffer.from(await response.arrayBuffer());
					const sha256 = sha256Bytes(bytes);
					if (sha256 !== completed.result.metadata?.sha256)
						throw new Error("Local checksum mismatch");
					successfulImages.push({ group: job.group, bytes, sha256, url });
					const smokeStage = smokeStages.find(
						(stage) => stage.jobId === job.id,
					);
					if (smokeStage) smokeStage.status = "succeeded";
					if (firstImageSeconds === null)
						firstImageSeconds = (Date.now() - startedAt) / 1000;
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					failures.push({
						jobId: job.id,
						group: job.group,
						error: message,
						...(failureDetails(error) === undefined
							? {}
							: { details: failureDetails(error) }),
					});
					const smokeStage = smokeStages.find(
						(stage) => stage.jobId === job.id,
					);
					if (smokeStage) {
						smokeStage.status = "failed";
						smokeStage.error = message;
					}
					if (
						input.scenePreview ||
						smokeJobIds.has(job.id) ||
						isWorkerLifecycleFailure(error)
					) {
						abortReason = message;
						break;
					}
				}
				durations.push((Date.now() - jobStarted) / 1000);
				const telemetry = getActiveVastAiWorkerTelemetry(user.id);
				if (telemetry) telemetrySnapshot = telemetry;
				if (!input.scenePreview && telemetry && firstImageSeconds !== null) {
					// Resource samples are intentionally captured after each completed job;
					// they are labeled sampled values, not claimed instantaneous peaks.
					const instance = await new VastAiCli().showInstances();
					const managed = instance.find((candidate) =>
						candidate.label?.includes("calibration-"),
					);
					if (managed?.id) {
						// Telemetry is best-effort and must never hold the calibration queue. A
						// stale SSH socket on a worker is not an inference failure.
						const sample = await new VastAiCli()
							.executeShell(
								managed.id,
								"nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits; free -b | awk '/Mem:/ {print $3}'; df -B1 /workspace | awk 'NR==2 {print $3}'",
								15_000,
							)
							.catch(() => "");
						const numbers = sample
							.split(/\s+/)
							.map(Number)
							.filter(Number.isFinite);
						if (numbers[0] !== undefined)
							peakGpuMiB = Math.max(peakGpuMiB ?? 0, numbers[0]);
						if (numbers[1] !== undefined)
							peakRamBytes = Math.max(peakRamBytes ?? 0, numbers[1]);
						if (numbers[2] !== undefined)
							peakDiskBytes = Math.max(peakDiskBytes ?? 0, numbers[2]);
					}
				}
			}
		} finally {
			const elapsedMinutes = (Date.now() - startedAt) / 60_000;
			if (elapsedMinutes >= 60) {
				abortReason = `Calibration target runtime of 60 minutes reached after ${successfulImages.length} successful image(s)`;
			}
			if (failures.length > 0 || abortReason) {
				for (const job of jobs) {
					const state = await loadJobForProcessing(job.id).catch(() => null);
					if (state && ["pending", "processing"].includes(state.status))
						await updateJob(job.id, {
							status: "failed",
							error:
								"Calibration stopped after a job failure; result preservation guard.",
						});
				}
			}
			await cleanupVastAiWorker(user.id);
		}

		const contactSheet = successfulImages.length
			? await buildContactSheet(successfulImages.map((image) => image.bytes))
			: null;
		const contactBundle = contactSheet
			? await AssetBundle.upload(
					"image",
					"vastai",
					[
						{
							key: "contactSheet",
							filename: "contact-sheet.png",
							contentType: "image/png",
							data: contactSheet,
						},
					],
					{ calibrationId, count: successfulImages.length },
					{ id: calibrationId },
				)
			: null;
		const sortedDurations = [...durations].toSorted((a, b) => a - b);
		const percentile = (ratio: number) =>
			sortedDurations.length
				? sortedDurations[
						Math.min(
							sortedDurations.length - 1,
							Math.floor((sortedDurations.length - 1) * ratio),
						)
					]
				: null;
		const workflowDir = path.join(process.cwd(), "scripts", "vastai");
		const report = {
			status:
				input.scenePreview && successfulImages.length === jobs.length
					? "preview-only"
					: failures.length === 0 && successfulImages.length === 40
						? "completed"
						: "partial-failure",
			calibrationId,
			model: VASTAI_PINNED_TEMPLATE.model,
			modelVariant: VASTAI_PINNED_TEMPLATE.modelVariant,
			modelRevision: VASTAI_PINNED_TEMPLATE.modelSources.map((source) => ({
				repository: source.repository,
				revision: source.revision,
			})),
			modelChecksums: VASTAI_PINNED_TEMPLATE.modelChecksums,
			dockerImage: VASTAI_PINNED_TEMPLATE.image,
			dockerDigest: VASTAI_PINNED_TEMPLATE.imageDigest,
			workflowChecksums: {
				t2i: await workflowChecksum(
					path.join(workflowDir, "flux2_t2i_api.json"),
				),
				i2i: await workflowChecksum(
					path.join(workflowDir, "flux2_i2i_api.json"),
				),
			},
			resolution: VASTAI_PINNED_TEMPLATE.resolution,
			steps: VASTAI_PINNED_TEMPLATE.steps,
			quantization: VASTAI_PINNED_TEMPLATE.modelVariant,
			vaeTiling: VASTAI_PINNED_TEMPLATE.vaeTiling,
			concurrency: VASTAI_PINNED_TEMPLATE.maxConcurrency,
			groups: CALIBRATION_GROUPS.map((group) => ({
				group: group.id,
				requested: jobs.filter((job) => job.group === group.id).length,
				succeeded: successfulImages.filter((image) => image.group === group.id)
					.length,
				failed: failures.filter((failure) => failure.group === group.id).length,
			})),
			progressiveSmoke: smokeStages,
			runtime: {
				provisioningSeconds: telemetrySnapshot?.provisioningSeconds ?? null,
				bootstrapSeconds: telemetrySnapshot?.bootstrapSeconds ?? null,
				comfyUiStartupSeconds: telemetrySnapshot?.comfyUiStartupSeconds ?? null,
				timeToFirstImageSeconds: firstImageSeconds,
				meanInferenceSeconds: durations.length
					? durations.reduce((sum, value) => sum + value, 0) / durations.length
					: null,
				p50InferenceSeconds: percentile(0.5),
				p95InferenceSeconds: percentile(0.95),
				peakGpuMiB: peakGpuMiB,
				peakRamBytes: peakRamBytes,
				peakDiskBytes: peakDiskBytes,
				note: "Per-image durations include the main OpenSlop job, local bundle upload and checksum read. Resource values are sampled after each image.",
			},
			transfer: {
				referenceBytesUploadedEstimate: input.scenePreview
					? null
					: referenceBytes.reduce((sum, bytes) => sum + bytes.byteLength, 0) *
						30,
				outputBytesDownloaded: successfulImages.reduce(
					(sum, image) => sum + image.bytes.byteLength,
					0,
				),
				checksumsVerified: successfulImages.length,
			},
			quality: {
				technicalSuccessRate: jobs.length
					? successfulImages.length / jobs.length
					: 0,
				visualQualityPassRate: null,
				characterConsistency: null,
				backgroundConsistency: null,
				styleConsistency: null,
				promptAdherence: null,
				duplicateCount:
					successfulImages.length -
					new Set(successfulImages.map((image) => image.sha256)).size,
				note: "Visual and consistency metrics require manual review; no reference group is marked PASS automatically.",
			},
			failures,
			abortReason,
			contactSheet: contactBundle
				? AssetBundle.fromResponse(contactBundle).resolve("contactSheet")
				: null,
			images: successfulImages.map(({ group, sha256, url }) => ({
				group,
				sha256,
				url,
			})),
			actualBilling: null,
		};
		const reportDir = path.join(
			process.cwd(),
			"tmp",
			"vastai-calibration",
			calibrationId,
		);
		await mkdir(reportDir, { recursive: true });
		const reportPath = path.join(reportDir, "benchmark-manifest.json");
		await writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");
		const remainingInstances = await new VastAiCli().showInstances();
		return NextResponse.json({
			report,
			localManifestPath: reportPath,
			remainingManagedInstances: remainingInstances.filter((instance) =>
				instance.label?.includes("calibration-"),
			).length,
		});
	}),
});
