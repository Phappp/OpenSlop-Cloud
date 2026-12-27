import { VASTAI_BENCHMARK_MANIFEST } from "./benchmark";
import {
	checkOffer,
	offerBandwidthRates,
	VASTAI_POLICY,
	type VastAiGpuProfile,
} from "./policy";
import { VASTAI_BANDWIDTH_WORKLOAD } from "./storage-policy";
import type { VastAiOffer } from "./types";

export const VASTAI_SCENARIO_DURATIONS_MINUTES = [
	15, 30, 45, 60, 90, 120,
] as const;
export const VASTAI_SCENARIO_IMAGE_COUNTS = [10, 20, 40, 100] as const;

/**
 * These values are deliberately policy inputs rather than guessed benchmark
 * results. A live Distilled FP8 benchmark must provide every stage before the
 * worker may use the dynamic estimate to authorize a rental.
 */
export const VASTAI_RUNTIME_ESTIMATION_POLICY = {
	runtimeSafetyMarginRatio: 0.15,
	defaultReferenceUploadGb: VASTAI_BANDWIDTH_WORKLOAD.defaultReferenceUploadGb,
	// Allow 2 MiB per 1024x576 RGB PNG including metadata. The historic
	// archive contains reports and workflows and is not an image size.
	defaultOutputArtifactMiB: 2,
} as const;

export type VastAiDistilledRuntimeBenchmark = {
	model: typeof VASTAI_POLICY.model;
	modelVariant: "Distilled FP8";
	resolution: "1024x576";
	steps: 4;
	concurrency: 1;
	provisioningSeconds: number;
	bootstrapSeconds: number;
	comfyUiStartupSeconds: number;
	modelLoadingSeconds: number;
	inferenceSecondsPerImage: number;
	cleanupSeconds: number;
	source: string;
	verifiedAt: string;
};

export type VastAiRuntimeBenchmarkStatus = {
	available: boolean;
	modelVariant: "Distilled FP8";
	reason?: string;
};

/**
 * Current repository evidence is intentionally not promoted to a runtime
 * benchmark. The old archive references Base FP8 and the Distilled manifest
 * has not been completed, so this remains null until a matching live run is
 * recorded.
 */
export const VERIFIED_DISTILLED_RUNTIME_BENCHMARK: VastAiDistilledRuntimeBenchmark | null =
	null;

export function distilledRuntimeBenchmarkStatus(): VastAiRuntimeBenchmarkStatus {
	if (VASTAI_BENCHMARK_MANIFEST.status !== "completed") {
		return {
			available: false,
			modelVariant: "Distilled FP8",
			reason:
				"Distilled FP8 runtime benchmark is not completed; Base FP8 measurements are excluded.",
		};
	}
	if (VASTAI_BENCHMARK_MANIFEST.modelVariant !== "Distilled FP8") {
		return {
			available: false,
			modelVariant: "Distilled FP8",
			reason: "The available benchmark manifest is not for Distilled FP8.",
		};
	}
	return VERIFIED_DISTILLED_RUNTIME_BENCHMARK
		? { available: true, modelVariant: "Distilled FP8" }
		: {
				available: false,
				modelVariant: "Distilled FP8",
				reason: "The Distilled FP8 manifest has no verified stage timings yet.",
			};
}

function finite(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonNegative(value: number | null | undefined): number {
	return value !== undefined && value !== null && Number.isFinite(value)
		? Math.max(0, value)
		: 0;
}

function transferSeconds(
	gigabytes: number,
	megabitsPerSecond: number | undefined,
): number | null {
	if (
		!megabitsPerSecond ||
		!Number.isFinite(megabitsPerSecond) ||
		megabitsPerSecond <= 0
	)
		return null;
	return (gigabytes * 8_000) / megabitsPerSecond;
}

export type VastAiRuntimeEstimateInput = {
	offer: VastAiOffer;
	imageCount: number;
	referenceUploadGb?: number;
	outputDownloadGb?: number;
	benchmark?: VastAiDistilledRuntimeBenchmark | null;
	safetyMarginRatio?: number;
};

export type VastAiRuntimeEstimate = {
	ready: boolean;
	imageCount: number;
	referenceUploadGb: number;
	outputDownloadGb: number;
	components: {
		provisioningSeconds: number | null;
		containerDownloadSeconds: number | null;
		modelDownloadSeconds: number | null;
		bootstrapSeconds: number | null;
		comfyUiStartupSeconds: number | null;
		modelLoadingSeconds: number | null;
		inferenceSeconds: number | null;
		referenceUploadSeconds: number | null;
		outputDownloadSeconds: number | null;
		cleanupSeconds: number | null;
	};
	baseSeconds: number | null;
	safetyMarginSeconds: number | null;
	estimatedSeconds: number | null;
	estimatedMinutes: number | null;
	hardTimeoutMinutes: number;
	withinHardTimeout: boolean;
	missing: string[];
};

function outputGbForImages(imageCount: number): number {
	return (
		(Math.max(0, imageCount) *
			VASTAI_RUNTIME_ESTIMATION_POLICY.defaultOutputArtifactMiB *
			1024 ** 2) /
		1e9
	);
}

export function estimateRuntime(
	input: VastAiRuntimeEstimateInput,
): VastAiRuntimeEstimate {
	const imageCount = Math.max(0, Math.floor(input.imageCount));
	const referenceUploadGb = nonNegative(
		input.referenceUploadGb ??
			VASTAI_RUNTIME_ESTIMATION_POLICY.defaultReferenceUploadGb,
	);
	const outputDownloadGb = nonNegative(
		input.outputDownloadGb ?? outputGbForImages(imageCount),
	);
	const rates = offerBandwidthRates(input.offer);
	const downMbps = finite(input.offer.inet_down);
	const upMbps = finite(input.offer.inet_up);
	const benchmark = input.benchmark ?? VERIFIED_DISTILLED_RUNTIME_BENCHMARK;
	const components = {
		provisioningSeconds: benchmark?.provisioningSeconds ?? null,
		containerDownloadSeconds: transferSeconds(
			VASTAI_BANDWIDTH_WORKLOAD.containerImageDownloadGb,
			downMbps ?? undefined,
		),
		modelDownloadSeconds: transferSeconds(
			VASTAI_BANDWIDTH_WORKLOAD.modelRepositoryUpperBoundDownloadGb,
			downMbps ?? undefined,
		),
		bootstrapSeconds: benchmark?.bootstrapSeconds ?? null,
		comfyUiStartupSeconds: benchmark?.comfyUiStartupSeconds ?? null,
		modelLoadingSeconds: benchmark?.modelLoadingSeconds ?? null,
		inferenceSeconds: benchmark
			? benchmark.inferenceSecondsPerImage * imageCount
			: null,
		referenceUploadSeconds: transferSeconds(
			referenceUploadGb,
			downMbps ?? undefined,
		),
		outputDownloadSeconds: transferSeconds(
			outputDownloadGb,
			upMbps ?? undefined,
		),
		cleanupSeconds: benchmark?.cleanupSeconds ?? null,
	};
	const missing: string[] = [];
	if (!benchmark) missing.push("verified Distilled FP8 stage timings");
	if (rates.downUsdPerGb === null || rates.upUsdPerGb === null)
		missing.push("bandwidth price");
	if (downMbps === null) missing.push("offer download speed");
	if (upMbps === null) missing.push("offer upload speed");
	const values = Object.values(components);
	if (benchmark && values.some((value) => value === null)) {
		for (const [name, value] of Object.entries(components)) {
			if (value === null && !missing.some((reason) => reason.includes(name)))
				missing.push(name);
		}
	}
	const baseSeconds = values.every((value) => value !== null)
		? values.reduce((sum, value) => sum + (value as number), 0)
		: null;
	const safetyMarginRatio = Math.max(
		0,
		input.safetyMarginRatio ??
			VASTAI_RUNTIME_ESTIMATION_POLICY.runtimeSafetyMarginRatio,
	);
	const safetyMarginSeconds =
		baseSeconds === null ? null : baseSeconds * safetyMarginRatio;
	const estimatedSeconds =
		baseSeconds === null || safetyMarginSeconds === null
			? null
			: baseSeconds + safetyMarginSeconds;
	const estimatedMinutes =
		estimatedSeconds === null ? null : estimatedSeconds / 60;
	return {
		ready: missing.length === 0 && estimatedSeconds !== null,
		imageCount,
		referenceUploadGb,
		outputDownloadGb,
		components,
		baseSeconds,
		safetyMarginSeconds,
		estimatedSeconds,
		estimatedMinutes,
		hardTimeoutMinutes: VASTAI_POLICY.maxTestRuntimeMinutes,
		withinHardTimeout:
			estimatedMinutes !== null &&
			estimatedMinutes <= VASTAI_POLICY.maxTestRuntimeMinutes,
		missing,
	};
}

export type VastAiDynamicCostEstimate = {
	ready: boolean;
	offerId: number;
	imageCount: number;
	referenceUploadGb: number;
	outputDownloadGb: number;
	gpuPricePerHourUsd: number | null;
	storagePricePerHourUsd: number | null;
	downloadPricePerGbUsd: number | null;
	uploadPricePerGbUsd: number | null;
	coldStartDownloadGb: number;
	coldStartDownloadCostUsd: number | null;
	estimatedGpuRuntimeMinutes: number | null;
	estimatedGpuRuntimeCostUsd: number | null;
	estimatedStorageRuntimeCostUsd: number | null;
	estimatedReferenceTransferCostUsd: number | null;
	estimatedOutputTransferCostUsd: number | null;
	safetyReserveUsd: number | null;
	estimatedTotalCostUsd: number | null;
	budgetUsd: number;
	withinBudget: boolean;
	withinHardTimeout: boolean;
	runtime: VastAiRuntimeEstimate;
	reasons: string[];
};

function rateOrNull(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function estimateDynamicOfferCost(
	input: VastAiRuntimeEstimateInput & { budgetUsd?: number },
): VastAiDynamicCostEstimate {
	const runtime = estimateRuntime(input);
	const gpuPricePerHourUsd = rateOrNull(
		input.offer.dph_base ?? input.offer.dph_total,
	);
	const storagePricePerHourUsd = rateOrNull(
		input.offer.storage_total_cost ?? input.offer.storage_hourly_cost,
	);
	const rates = offerBandwidthRates(input.offer);
	const downloadPricePerGbUsd = rates.downUsdPerGb;
	const uploadPricePerGbUsd = rates.upUsdPerGb;
	const coldStartDownloadGb =
		VASTAI_BANDWIDTH_WORKLOAD.containerImageDownloadGb +
		VASTAI_BANDWIDTH_WORKLOAD.modelRepositoryUpperBoundDownloadGb;
	const coldStartDownloadCostUsd =
		downloadPricePerGbUsd === null
			? null
			: coldStartDownloadGb * downloadPricePerGbUsd;
	const estimatedGpuRuntimeCostUsd =
		runtime.estimatedMinutes === null || gpuPricePerHourUsd === null
			? null
			: (runtime.estimatedMinutes / 60) * gpuPricePerHourUsd;
	const estimatedStorageRuntimeCostUsd =
		runtime.estimatedMinutes === null || storagePricePerHourUsd === null
			? null
			: (runtime.estimatedMinutes / 60) * storagePricePerHourUsd;
	const estimatedReferenceTransferCostUsd =
		downloadPricePerGbUsd === null
			? null
			: runtime.referenceUploadGb * downloadPricePerGbUsd;
	const estimatedOutputTransferCostUsd =
		uploadPricePerGbUsd === null
			? null
			: runtime.outputDownloadGb * uploadPricePerGbUsd;
	const safetyReserveUsd =
		runtime.safetyMarginSeconds === null ||
		gpuPricePerHourUsd === null ||
		storagePricePerHourUsd === null
			? null
			: (runtime.safetyMarginSeconds / 3600) *
				(gpuPricePerHourUsd + storagePricePerHourUsd);
	const estimatedTotalCostUsd = [
		estimatedGpuRuntimeCostUsd,
		estimatedStorageRuntimeCostUsd,
		safetyReserveUsd,
		coldStartDownloadCostUsd,
		estimatedReferenceTransferCostUsd,
		estimatedOutputTransferCostUsd,
	].every((value) => value !== null)
		? (estimatedGpuRuntimeCostUsd as number) +
			(estimatedStorageRuntimeCostUsd as number) +
			(safetyReserveUsd as number) +
			(coldStartDownloadCostUsd as number) +
			(estimatedReferenceTransferCostUsd as number) +
			(estimatedOutputTransferCostUsd as number)
		: null;
	const budgetUsd = input.budgetUsd ?? VASTAI_POLICY.maxTestBudgetUsd;
	const reasons = [...runtime.missing];
	if (runtime.estimatedMinutes !== null && !runtime.withinHardTimeout)
		reasons.push(
			`estimated runtime exceeds ${VASTAI_POLICY.maxTestRuntimeMinutes} minutes`,
		);
	if (estimatedTotalCostUsd !== null && estimatedTotalCostUsd > budgetUsd)
		reasons.push(`estimated cost exceeds $${budgetUsd.toFixed(2)}`);
	return {
		ready: runtime.ready && estimatedTotalCostUsd !== null,
		offerId: input.offer.id,
		imageCount: runtime.imageCount,
		referenceUploadGb: runtime.referenceUploadGb,
		outputDownloadGb: runtime.outputDownloadGb,
		gpuPricePerHourUsd,
		storagePricePerHourUsd,
		downloadPricePerGbUsd,
		uploadPricePerGbUsd,
		coldStartDownloadGb,
		coldStartDownloadCostUsd,
		estimatedGpuRuntimeMinutes: runtime.estimatedMinutes,
		estimatedGpuRuntimeCostUsd,
		estimatedStorageRuntimeCostUsd,
		estimatedReferenceTransferCostUsd,
		estimatedOutputTransferCostUsd,
		safetyReserveUsd,
		estimatedTotalCostUsd,
		budgetUsd,
		withinBudget:
			estimatedTotalCostUsd !== null && estimatedTotalCostUsd <= budgetUsd,
		withinHardTimeout: runtime.withinHardTimeout,
		runtime,
		reasons,
	};
}

export type VastAiDurationScenario = {
	durationMinutes: number;
	imageCount: number;
	completionTimeVerified: false;
	estimatedOutputDownloadGb: number;
	baseRentalCostUsd: number | null;
	safetyReserveUsd: number | null;
	coldStartDownloadCostUsd: number | null;
	referenceTransferCostUsd: number | null;
	outputTransferCostUsd: number | null;
	estimatedTotalCostUsd: number | null;
	withinBudget: boolean;
};

export function estimateDurationScenario(input: {
	offer: VastAiOffer;
	durationMinutes: number;
	imageCount: number;
	referenceUploadGb?: number;
	budgetUsd?: number;
	safetyMarginRatio?: number;
}): VastAiDurationScenario {
	const durationMinutes = Math.max(0, input.durationMinutes);
	const imageCount = Math.max(0, Math.floor(input.imageCount));
	const referenceUploadGb = nonNegative(
		input.referenceUploadGb ??
			VASTAI_RUNTIME_ESTIMATION_POLICY.defaultReferenceUploadGb,
	);
	const outputDownloadGb = outputGbForImages(imageCount);
	const gpuPrice = rateOrNull(input.offer.dph_base ?? input.offer.dph_total);
	const storagePrice = rateOrNull(
		input.offer.storage_total_cost ?? input.offer.storage_hourly_cost,
	);
	const rates = offerBandwidthRates(input.offer);
	const coldStartDownloadGb =
		VASTAI_BANDWIDTH_WORKLOAD.containerImageDownloadGb +
		VASTAI_BANDWIDTH_WORKLOAD.modelRepositoryUpperBoundDownloadGb;
	const coldStartDownloadCostUsd =
		rates.downUsdPerGb === null
			? null
			: coldStartDownloadGb * rates.downUsdPerGb;
	const referenceTransferCostUsd =
		rates.downUsdPerGb === null ? null : referenceUploadGb * rates.downUsdPerGb;
	const outputTransferCostUsd =
		rates.upUsdPerGb === null ? null : outputDownloadGb * rates.upUsdPerGb;
	const baseRentalCostUsd =
		gpuPrice === null || storagePrice === null
			? null
			: ((gpuPrice + storagePrice) * durationMinutes) / 60;
	const safetyMarginRatio = Math.max(
		0,
		input.safetyMarginRatio ??
			VASTAI_RUNTIME_ESTIMATION_POLICY.runtimeSafetyMarginRatio,
	);
	const safetyReserveUsd =
		baseRentalCostUsd === null ? null : baseRentalCostUsd * safetyMarginRatio;
	const estimatedTotalCostUsd = [
		baseRentalCostUsd,
		safetyReserveUsd,
		coldStartDownloadCostUsd,
		referenceTransferCostUsd,
		outputTransferCostUsd,
	].every((value) => value !== null)
		? (baseRentalCostUsd as number) +
			(safetyReserveUsd as number) +
			(coldStartDownloadCostUsd as number) +
			(referenceTransferCostUsd as number) +
			(outputTransferCostUsd as number)
		: null;
	const budgetUsd = input.budgetUsd ?? VASTAI_POLICY.maxTestBudgetUsd;
	return {
		durationMinutes,
		imageCount,
		completionTimeVerified: false,
		estimatedOutputDownloadGb: outputDownloadGb,
		baseRentalCostUsd,
		safetyReserveUsd,
		coldStartDownloadCostUsd,
		referenceTransferCostUsd,
		outputTransferCostUsd,
		estimatedTotalCostUsd,
		withinBudget:
			estimatedTotalCostUsd !== null && estimatedTotalCostUsd <= budgetUsd,
	};
}

export function buildDurationScenarioMatrix(input: {
	offer: VastAiOffer;
	durations?: readonly number[];
	imageCounts?: readonly number[];
	budgetUsd?: number;
	referenceUploadGb?: number;
}): VastAiDurationScenario[] {
	const durations = input.durations ?? VASTAI_SCENARIO_DURATIONS_MINUTES;
	const imageCounts = input.imageCounts ?? VASTAI_SCENARIO_IMAGE_COUNTS;
	return durations.flatMap((durationMinutes) =>
		imageCounts.map((imageCount) =>
			estimateDurationScenario({
				offer: input.offer,
				durationMinutes,
				imageCount,
				budgetUsd: input.budgetUsd,
				referenceUploadGb: input.referenceUploadGb,
			}),
		),
	);
}

export type VastAiDynamicOfferAssessment = {
	offer: VastAiOffer;
	eligible: boolean;
	reasons: string[];
	cost: VastAiDynamicCostEstimate;
};

export function rankOffersForBatch(input: {
	offers: VastAiOffer[];
	profile: VastAiGpuProfile;
	imageCount: number;
	budgetUsd?: number;
	referenceUploadGb?: number;
	outputDownloadGb?: number;
	benchmark?: VastAiDistilledRuntimeBenchmark | null;
}): VastAiDynamicOfferAssessment[] {
	return input.offers
		.map((offer) => {
			const policy = checkOffer(offer, input.profile);
			const cost = estimateDynamicOfferCost({
				offer,
				imageCount: input.imageCount,
				referenceUploadGb: input.referenceUploadGb,
				outputDownloadGb: input.outputDownloadGb,
				benchmark: input.benchmark,
				budgetUsd: input.budgetUsd,
			});
			const reasons = [...policy.reasons, ...cost.reasons];
			return {
				offer,
				eligible:
					policy.eligible &&
					cost.ready &&
					cost.withinBudget &&
					cost.withinHardTimeout,
				reasons,
				cost,
			};
		})
		.toSorted((left, right) => {
			if (left.eligible !== right.eligible) return left.eligible ? -1 : 1;
			const leftCost =
				left.cost.estimatedTotalCostUsd ?? Number.POSITIVE_INFINITY;
			const rightCost =
				right.cost.estimatedTotalCostUsd ?? Number.POSITIVE_INFINITY;
			return leftCost - rightCost;
		});
}
