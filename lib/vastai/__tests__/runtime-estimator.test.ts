import { describe, expect, it } from "vitest";
import {
	buildDurationScenarioMatrix,
	distilledRuntimeBenchmarkStatus,
	estimateDynamicOfferCost,
	estimateDurationScenario,
	estimateRuntime,
	rankOffersForBatch,
	type VastAiDistilledRuntimeBenchmark,
} from "../runtime-estimator";
import { VASTAI_GPU_PROFILES } from "../policy";

const benchmark: VastAiDistilledRuntimeBenchmark = {
	model: "black-forest-labs/FLUX.2-klein-4B",
	modelVariant: "Distilled FP8",
	resolution: "1024x576",
	steps: 4,
	concurrency: 1,
	provisioningSeconds: 30,
	bootstrapSeconds: 20,
	comfyUiStartupSeconds: 15,
	modelLoadingSeconds: 40,
	inferenceSecondsPerImage: 1.5,
	cleanupSeconds: 10,
	source: "test fixture only",
	verifiedAt: "2026-01-01T00:00:00.000Z",
};

function offer(id = 51632228) {
	return {
		id,
		gpu_name: "RTX 3060",
		gpu_ram: 12_288,
		cpu_ram: 32_104,
		num_gpus: 1,
		dph_base: 0.0666666667,
		dph_total: 0.0736111111,
		storage_total_cost: 0.0069444444,
		disk_space: 342,
		reliability: 0.9977,
		verification: "verified",
		is_vm_deverified: false,
		rentable: true,
		inet_down: 592.5,
		inet_up: 538.7,
		inet_down_cost: 0.01953125,
		inet_up_cost: 0.01953125,
	};
}

describe("Vast.ai dynamic rental cost estimator", () => {
	it("prices output transfer in GB using the per-image PNG allowance", () => {
		const quote = estimateDurationScenario({
			offer: offer(),
			durationMinutes: 45,
			imageCount: 64,
		});
		expect(quote.estimatedOutputDownloadGb).toBeCloseTo(0.134217728, 9);
		expect(quote.outputTransferCostUsd).toBeCloseTo(
			0.134217728 * offer().inet_up_cost,
			9,
		);
	});
	it("does not treat historical Base FP8 data as a Distilled runtime benchmark", () => {
		const status = distilledRuntimeBenchmarkStatus();
		expect(status.available).toBe(false);
		expect(status.reason).toContain("Base FP8");
		const estimate = estimateRuntime({ offer: offer(), imageCount: 40 });
		expect(estimate.ready).toBe(false);
		expect(estimate.estimatedMinutes).toBeNull();
		expect(estimate.missing).toContain("verified Distilled FP8 stage timings");
	});

	it("uses every runtime component when a matching Distilled benchmark is supplied", () => {
		const estimate = estimateRuntime({
			offer: offer(),
			imageCount: 20,
			referenceUploadGb: 0.2,
			benchmark,
		});
		expect(estimate.ready).toBe(true);
		expect(estimate.components.provisioningSeconds).toBe(30);
		expect(estimate.components.containerDownloadSeconds).toBeGreaterThan(0);
		expect(estimate.components.modelDownloadSeconds).toBeGreaterThan(0);
		expect(estimate.components.inferenceSeconds).toBe(30);
		expect(estimate.components.referenceUploadSeconds).toBeGreaterThan(0);
		expect(estimate.components.outputDownloadSeconds).toBeGreaterThan(0);
		expect(estimate.estimatedMinutes).toBeGreaterThan(5);
		expect(estimate.withinHardTimeout).toBe(true);
	});

	it("separates cold-start, runtime, transfer and safety reserve costs", () => {
		const cost = estimateDynamicOfferCost({
			offer: offer(),
			imageCount: 40,
			referenceUploadGb: 0.1,
			benchmark,
			budgetUsd: 0.5,
		});
		expect(cost.ready).toBe(true);
		expect(cost.coldStartDownloadCostUsd).toBeGreaterThan(0);
		expect(cost.estimatedGpuRuntimeMinutes).toBeGreaterThan(0);
		expect(cost.estimatedReferenceTransferCostUsd).toBeGreaterThan(0);
		expect(cost.estimatedOutputTransferCostUsd).toBeGreaterThan(0);
		expect(cost.safetyReserveUsd).toBeGreaterThan(0);
		expect(cost.estimatedTotalCostUsd).toBe(
			(cost.estimatedGpuRuntimeCostUsd ?? 0) +
				(cost.estimatedStorageRuntimeCostUsd ?? 0) +
				(cost.safetyReserveUsd ?? 0) +
				(cost.coldStartDownloadCostUsd ?? 0) +
				(cost.estimatedReferenceTransferCostUsd ?? 0) +
				(cost.estimatedOutputTransferCostUsd ?? 0),
		);
		expect(cost.estimatedTotalCostUsd).toBeLessThan(0.5);
	});

	it("builds all duration and quantity scenarios without claiming completion", () => {
		const scenarios = buildDurationScenarioMatrix({ offer: offer() });
		expect(scenarios).toHaveLength(24);
		expect(
			scenarios.every((scenario) => scenario.completionTimeVerified === false),
		).toBe(true);
		expect(
			scenarios.find(
				(scenario) =>
					scenario.durationMinutes === 120 && scenario.imageCount === 100,
			)?.estimatedTotalCostUsd,
		).toBeGreaterThan(
			scenarios.find(
				(scenario) =>
					scenario.durationMinutes === 15 && scenario.imageCount === 10,
			)?.estimatedTotalCostUsd ?? 0,
		);
	});

	it("ranks a batch by dynamic estimated cost and keeps the policy gate", () => {
		const expensive = { ...offer(1), inet_down_cost: 0.05, inet_up_cost: 0.05 };
		const cheap = { ...offer(2), inet_down_cost: 0.001, inet_up_cost: 0.001 };
		const ranked = rankOffersForBatch({
			offers: [expensive, cheap],
			profile: VASTAI_GPU_PROFILES[0],
			imageCount: 10,
			benchmark,
			budgetUsd: 0.5,
		});
		expect(ranked[0]?.offer.id).toBe(2);
		expect(ranked[0]?.eligible).toBe(true);
	});
});
