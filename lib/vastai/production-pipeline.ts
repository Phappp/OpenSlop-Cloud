import { createHash } from "node:crypto";
import { lifecyclePlan } from "./lifecycle-modes";
import {
	selectSceneReferences,
	type CharacterBible,
	type EnvironmentBible,
	type SceneContinuity,
} from "./character-consistency";
import { VASTAI_DEFAULTS } from "./defaults";
import {
	checkpointForJobs,
	resumeJobs,
	type VastAiProductionCheckpoint,
} from "./checkpoints";
import type { VastAiImageJob, VastAiOperationMode } from "./types";

export const VASTAI_PIPELINE_STAGES = [
	"script-analysis",
	"character-bible",
	"environment-bible",
	"scene-plan",
	"prompt-preparation",
	"image-batch",
	"quality-control",
	"download",
	"cleanup",
	"video-continue",
] as const;

export type ProductionSceneInput = SceneContinuity & {
	prompt: string;
	referenceAssetIds?: string[];
};

export type VastAiInferenceProfile = {
	quantization: "FP8" | "Q5_K_M" | "Q4_K_M";
	resolution: "1024x576" | "768x432";
	vaeTiling: boolean;
	maxReferenceImages: number;
	concurrency: 1;
	reason: string;
};

export type VastAiProductionPlan = {
	version: "vastai-production.v2";
	projectId: string;
	mode: VastAiOperationMode;
	model: string;
	stages: readonly (typeof VASTAI_PIPELINE_STAGES)[number][];
	jobs: VastAiImageJob[];
	inference: VastAiInferenceProfile;
	lifecycle: ReturnType<typeof lifecyclePlan>;
	deduplicatedJobCount: number;
	warnings: string[];
	checkpoint: VastAiProductionCheckpoint;
};

function jobIdFor(input: {
	projectId: string;
	sceneId: string;
	prompt: string;
	referenceAssetIds: readonly string[];
}): string {
	return createHash("sha256")
		.update(
			JSON.stringify({
				...input,
				referenceAssetIds: [...input.referenceAssetIds].toSorted(),
			}),
		)
		.digest("hex");
}

export function selectInferenceProfile(input: {
	observedPeakGpuMiB?: number;
	maxReferenceImages: number;
	resolution?: "1024x576" | "768x432";
}): VastAiInferenceProfile {
	const maxVram = 12_288;
	const observedPeak = input.observedPeakGpuMiB ?? 11_693;
	const nearVramLimit = observedPeak >= maxVram * 0.95;
	const references = Math.min(3, Math.max(1, input.maxReferenceImages));
	if (nearVramLimit && references >= 3) {
		return {
			quantization: "FP8",
			resolution: input.resolution ?? "1024x576",
			vaeTiling: true,
			maxReferenceImages: 3,
			concurrency: 1,
			reason:
				"Peak VRAM is within 5% of the 12GB limit; keep the verified FP8 bundle, VAE tiling and single-flight inference. Q4_K_M remains an explicit fallback that needs its own pinned manifest.",
		};
	}
	return {
		quantization: "FP8",
		resolution: input.resolution ?? "1024x576",
		vaeTiling: true,
		maxReferenceImages: references,
		concurrency: 1,
		reason:
			"Benchmark-compatible 3060 profile with single-flight inference and VAE tiling.",
	};
}

export function buildProductionPlan(input: {
	projectId: string;
	script: string;
	scenes: readonly ProductionSceneInput[];
	characters?: readonly CharacterBible[];
	environments?: readonly EnvironmentBible[];
	mode?: VastAiOperationMode;
	observedPeakGpuMiB?: number;
	checkpoint?: VastAiProductionCheckpoint;
}): VastAiProductionPlan {
	if (!input.projectId.trim()) throw new Error("projectId is required");
	if (!input.script.trim()) throw new Error("script is required");
	if (input.scenes.length === 0)
		throw new Error("at least one scene is required");
	const characters = input.characters ?? [];
	const environments = input.environments ?? [];
	const jobsByKey = new Map<string, VastAiImageJob>();
	const warnings: string[] = [];
	for (const scene of input.scenes) {
		const selected = selectSceneReferences({
			scene,
			characters,
			environments,
			maxReferences: VASTAI_DEFAULTS.maxReferenceImages,
		});
		const references = [
			...new Set([...(scene.referenceAssetIds ?? []), ...selected]),
		].slice(0, VASTAI_DEFAULTS.maxReferenceImages);
		if (
			scene.referenceAssetIds &&
			scene.referenceAssetIds.length > VASTAI_DEFAULTS.maxReferenceImages
		)
			warnings.push(
				`${scene.sceneId}: reference list capped at ${VASTAI_DEFAULTS.maxReferenceImages}`,
			);
		const jobKey = jobIdFor({
			projectId: input.projectId,
			sceneId: scene.sceneId,
			prompt: scene.prompt,
			referenceAssetIds: references,
		});
		if (jobsByKey.has(jobKey)) continue;
		jobsByKey.set(jobKey, {
			jobId: jobKey,
			projectId: input.projectId,
			sceneId: scene.sceneId,
			prompt: scene.prompt,
			referenceAssetIds: references,
			status: "queued",
			attempt: 0,
			maxAttempts: VASTAI_DEFAULTS.maxRetriesPerImage,
		});
	}
	if (characters.length === 0)
		warnings.push(
			"No Character Bible supplied; consistency is review-required.",
		);
	if (environments.length === 0)
		warnings.push(
			"No Environment Bible supplied; background continuity is review-required.",
		);
	const jobs = resumeJobs([...jobsByKey.values()], input.checkpoint);
	return {
		version: "vastai-production.v2",
		projectId: input.projectId,
		mode: input.mode ?? VASTAI_DEFAULTS.operationMode,
		model: VASTAI_DEFAULTS.model,
		stages: VASTAI_PIPELINE_STAGES,
		jobs,
		inference: selectInferenceProfile({
			observedPeakGpuMiB: input.observedPeakGpuMiB,
			maxReferenceImages: Math.max(
				1,
				...jobs.map((job) => job.referenceAssetIds.length),
			),
		}),
		lifecycle: lifecyclePlan(input.mode ?? VASTAI_DEFAULTS.operationMode),
		deduplicatedJobCount: input.scenes.length - jobs.length,
		warnings,
		checkpoint: checkpointForJobs(input.projectId, jobs),
	};
}

export function assertBudgetGuard(input: {
	estimatedUsd: number;
	budgetUsd: number;
	activeInstanceCount: number;
	maxConcurrentInstances?: number;
}): void {
	if (input.estimatedUsd > input.budgetUsd)
		throw new Error(
			`Budget guard: estimated $${input.estimatedUsd.toFixed(4)} exceeds $${input.budgetUsd.toFixed(4)}`,
		);
	if (input.activeInstanceCount >= (input.maxConcurrentInstances ?? 1))
		throw new Error(
			"Duplicate instance guard: another Vast.ai instance is active",
		);
}
