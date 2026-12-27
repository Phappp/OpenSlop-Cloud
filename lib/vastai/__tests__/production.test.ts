import { describe, expect, it } from "vitest";
import {
	assessGeneratedImage,
	qualityRollup,
	sha256Bytes,
} from "../quality-control";
import { assertAutoDestroySafe, lifecyclePlan } from "../lifecycle-modes";
import {
	buildProductionPlan,
	selectInferenceProfile,
} from "../production-pipeline";
import { compareLifecycleModes, compareStopWithDestroy } from "../cost-engine";
import {
	checkpointForJobs,
	hasDuplicateJobIds,
	jobsNeedingSubmission,
	resumeJobs,
} from "../checkpoints";
import { verifyDeployment } from "../deployment-verification";
import { VASTAI_PINNED_TEMPLATE } from "../deployment-template";
import { join } from "node:path";

describe("Vast.ai production guardrails", () => {
	it("deduplicates image jobs and selects Character Bible references", () => {
		const plan = buildProductionPlan({
			projectId: "11111111-1111-4111-8111-111111111111",
			script: "A short story",
			characters: [
				{
					characterId: "operator",
					name: "Operator",
					visualIdentity: "round stickman head",
					outfit: "yellow raincoat",
					accessories: ["red radio"],
					styleReferenceAssetIds: ["style-1"],
					characterSheetAssetIds: ["sheet-1"],
					expressionReferenceAssetIds: ["expression-1"],
					poseReferenceAssetIds: ["pose-1"],
				},
			],
			environments: [
				{
					environmentId: "station",
					description: "snowy station",
					backgroundReferenceAssetIds: ["background-1"],
					continuityNotes: [],
				},
			],
			scenes: [
				{
					sceneId: "scene-1",
					prompt: "At the station",
					characterIds: ["operator"],
					environmentId: "station",
					visualIntent: "wide",
					assetsReused: [],
				},
				{
					sceneId: "scene-1",
					prompt: "At the station",
					characterIds: ["operator"],
					environmentId: "station",
					visualIntent: "wide",
					assetsReused: [],
				},
			],
		});
		expect(plan.jobs).toHaveLength(1);
		expect(plan.deduplicatedJobCount).toBe(1);
		expect(plan.jobs[0]?.referenceAssetIds).toContain("sheet-1");
	});

	it("blocks ephemeral destroy until download and checksums are verified", () => {
		expect(lifecyclePlan("ephemeral").cleanupAction).toBe("destroy");
		expect(() =>
			assertAutoDestroySafe({
				mode: "ephemeral",
				jobs: [],
				downloadsVerified: false,
				checksumsValid: true,
			}),
		).toThrow("downloaded");
		expect(() =>
			assertAutoDestroySafe({
				mode: "ephemeral",
				jobs: [],
				downloadsVerified: true,
				checksumsValid: true,
			}),
		).not.toThrow();
	});

	it("keeps technical and visual quality as separate measures", () => {
		const decisions = [
			assessGeneratedImage({
				technicalSuccess: true,
				duplicate: false,
				visualQualityPass: true,
			}),
			assessGeneratedImage({
				technicalSuccess: true,
				duplicate: false,
				visualQualityPass: false,
			}),
			assessGeneratedImage({
				technicalSuccess: false,
				duplicate: false,
				failureReason: "OOM",
			}),
		];
		const rollup = qualityRollup(decisions);
		expect(rollup.technicalSuccessRate).toBeCloseTo(2 / 3);
		expect(rollup.visualQualityPassRate).toBe(1 / 2);
		expect(rollup.failedReasons.OOM).toBe(1);
	});

	it("uses a single-flight fallback near the VRAM ceiling", () => {
		expect(
			selectInferenceProfile({
				observedPeakGpuMiB: 11_693,
				maxReferenceImages: 3,
			}).quantization,
		).toBe("FP8");
		expect(
			selectInferenceProfile({
				observedPeakGpuMiB: 10_000,
				maxReferenceImages: 1,
			}).concurrency,
		).toBe(1);
	});

	it("compares stop retention with destroy and re-provision", () => {
		const comparison = compareStopWithDestroy({
			storageHourlyUsd: 0.046296,
			gpuHourlyUsd: 0.064,
			modelLoadSeconds: 600,
			nextRunAfterHours: 1,
		});
		expect(comparison.recommended).toBe("destroy");
		expect(sha256Bytes(new Uint8Array([1, 2, 3]))).toHaveLength(64);
	});

	it("includes bandwidth in Ephemeral versus Stop/Persistent comparison", () => {
		const comparison = compareLifecycleModes({
			gpuHourlyUsd: 0.064,
			storageHourlyUsd: 0.001,
			batchRuntimeHours: 1,
			reuseAfterHours: 24,
			modelLoadSeconds: 600,
			modelDownloadGb: 12.4518,
			bandwidthDownloadUsdPerGb: 0.053,
		});
		expect(comparison.modelColdStartUsd).toBeGreaterThan(0.4);
		expect(comparison.recommended).toBe("stop");
	});

	it("resumes completed jobs without creating duplicate submissions", () => {
		const plan = buildProductionPlan({
			projectId: "11111111-1111-4111-8111-111111111111",
			script: "A restartable story",
			scenes: [
				{
					sceneId: "scene-1",
					prompt: "one",
					characterIds: [],
					visualIntent: "wide",
					assetsReused: [],
				},
				{
					sceneId: "scene-2",
					prompt: "two",
					characterIds: [],
					visualIntent: "close",
					assetsReused: [],
				},
			],
		});
		const completed = {
			...plan.jobs[0],
			status: "succeeded" as const,
			attempt: 1,
		};
		const resumed = resumeJobs(
			plan.jobs,
			checkpointForJobs(plan.projectId, [completed]),
		);
		expect(resumed[0]?.status).toBe("succeeded");
		expect(resumed[1]?.status).toBe("queued");
		expect(jobsNeedingSubmission(resumed)).toHaveLength(1);
		expect(hasDuplicateJobIds(resumed)).toBe(false);
	});

	it("keeps 3-reference acceptance offline and forces single-flight inference", () => {
		const characters = ["a", "b", "c"].map((characterId) => ({
			characterId,
			name: characterId,
			visualIdentity: "round stickman head",
			outfit: "yellow coat",
			accessories: [],
			styleReferenceAssetIds: [`style-${characterId}`],
			characterSheetAssetIds: [`sheet-${characterId}`],
			expressionReferenceAssetIds: [`expression-${characterId}`],
			poseReferenceAssetIds: [`pose-${characterId}`],
		}));
		const plan = buildProductionPlan({
			projectId: "11111111-1111-4111-8111-111111111111",
			script: "Twenty-four scene acceptance fixture",
			characters,
			environments: ["station", "tunnel", "beacon"].map((environmentId) => ({
				environmentId,
				description: `${environmentId} environment`,
				backgroundReferenceAssetIds: [`background-${environmentId}`],
				continuityNotes: [],
			})),
			scenes: Array.from({ length: 24 }, (_, index) => ({
				sceneId: `scene-${index + 1}`,
				prompt: `stickman shot ${index + 1}`,
				characterIds: characters.map((character) => character.characterId),
				environmentId: ["station", "tunnel", "beacon"][index % 3],
				visualIntent: index % 2 ? "close expression" : "wide camera",
				assetsReused: [],
				referenceAssetIds: [
					`manual-${index + 1}-1`,
					`manual-${index + 1}-2`,
					`manual-${index + 1}-3`,
				],
			})),
			observedPeakGpuMiB: 11_693,
		});
		expect(plan.jobs).toHaveLength(24);
		expect(
			Math.max(...plan.jobs.map((job) => job.referenceAssetIds.length)),
		).toBe(3);
		expect(plan.inference.quantization).toBe("FP8");
		expect(plan.inference.concurrency).toBe(1);
		expect(plan.warnings).toEqual([]);
	});

	it("fails closed when deployment checksums or image digest are missing", () => {
		const blocked = verifyDeployment({
			workflowPath: join(
				process.cwd(),
				"scripts",
				"vastai",
				"deployment-manifest.json",
			),
		});
		expect(blocked.ready).toBe(false);
		expect(blocked.missing).toContain("container image digest");
		expect(blocked.missing).toContain(
			"model checksum: diffusion_models/flux-2-klein-4b-fp8.safetensors",
		);
		const checksums = VASTAI_PINNED_TEMPLATE.modelChecksums;
		const ready = verifyDeployment({
			imageDigest: "sha256:" + "b".repeat(64),
			modelChecksums: checksums,
			customNodeRevision: VASTAI_PINNED_TEMPLATE.customNodes[0]?.revision,
			licenseAcknowledged: VASTAI_PINNED_TEMPLATE.modelLicense,
			workflowPath: join(
				process.cwd(),
				"scripts",
				"vastai",
				"deployment-manifest.json",
			),
		});
		expect(ready.ready).toBe(true);
	});
});
