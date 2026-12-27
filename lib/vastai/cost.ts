import type { VastAiBandwidthWorkload, VastAiOffer } from "./types";
import { offerBandwidthRates, VASTAI_POLICY } from "./policy";
import { VASTAI_BANDWIDTH_WORKLOAD } from "./storage-policy";

export type VastAiCostEstimate = {
	gpuHourlyUsd: number;
	storageHourlyUsd: number;
	bandwidthReserveUsd: number;
	bandwidthDownloadGb: number;
	bandwidthUploadGb: number;
	bandwidthDownloadUsd: number | null;
	bandwidthUploadUsd: number | null;
	bandwidthDownloadCostPerGbUsd: number | null;
	bandwidthUploadCostPerGbUsd: number | null;
	containerImageDownloadGb: number;
	modelDownloadGb: number;
	bandwidthDownCostPerTbUsd: number | null;
	bandwidthUpCostPerTbUsd: number | null;
	bandwidthPricingKnown: boolean;
	maxRuntimeMinutes: number;
	maxRuntimeUsd: number;
	maxTotalUsd: number | null;
	budgetUsd: number;
	withinBudget: boolean;
	storagePricingKnown: boolean;
	notes: string[];
};

function finite(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Estimates the worst-case test session without pretending bandwidth pricing
 * is known when the offer payload does not provide it.
 */
export function estimateOfferCost(
	offer: VastAiOffer,
	maxRuntimeMinutes: number = VASTAI_POLICY.maxTestRuntimeMinutes,
	workload: VastAiBandwidthWorkload = {},
): VastAiCostEstimate {
	const gpuHourlyUsd = finite(offer.dph_base) ?? finite(offer.dph_total) ?? 0;
	const storageHourlyUsd =
		finite(offer.storage_total_cost) ?? finite(offer.storage_hourly_cost) ?? 0;
	const storagePricingKnown =
		finite(offer.storage_total_cost) !== null ||
		finite(offer.storage_hourly_cost) !== null;
	const bandwidthReserveUsd = finite(offer.bandwidth_cost) ?? 0;
	const bandwidthRates = offerBandwidthRates(offer);
	const bandwidthDownCostPerTbUsd =
		bandwidthRates.downUsdPerGb === null
			? null
			: bandwidthRates.downUsdPerGb * 1_000;
	const bandwidthUpCostPerTbUsd =
		bandwidthRates.upUsdPerGb === null
			? null
			: bandwidthRates.upUsdPerGb * 1_000;
	const bandwidthPricingKnown =
		bandwidthRates.downUsdPerGb !== null && bandwidthRates.upUsdPerGb !== null;
	const containerImageDownloadGb = Math.max(
		0,
		workload.containerImageDownloadGb ??
			VASTAI_BANDWIDTH_WORKLOAD.containerImageDownloadGb,
	);
	const modelDownloadGb = Math.max(
		0,
		workload.modelDownloadGb ??
			VASTAI_BANDWIDTH_WORKLOAD.modelRepositoryUpperBoundDownloadGb,
	);
	// Reference files travel to the worker (download direction); generated
	// images travel back to local storage (upload direction).
	const bandwidthDownloadGb =
		containerImageDownloadGb +
		modelDownloadGb +
		Math.max(
			0,
			workload.referenceUploadGb ??
				VASTAI_BANDWIDTH_WORKLOAD.defaultReferenceUploadGb,
		);
	const bandwidthUploadGb = Math.max(
		0,
		workload.generatedOutputDownloadGb ??
			VASTAI_BANDWIDTH_WORKLOAD.defaultGeneratedOutputDownloadGb,
	);
	const bandwidthDownloadUsd = bandwidthPricingKnown
		? bandwidthDownloadGb * (bandwidthRates.downUsdPerGb as number)
		: null;
	const bandwidthUploadUsd = bandwidthPricingKnown
		? bandwidthUploadGb * (bandwidthRates.upUsdPerGb as number)
		: null;
	const hours = maxRuntimeMinutes / 60;
	const maxRuntimeUsd = (gpuHourlyUsd + storageHourlyUsd) * hours;
	const pricingComplete = storagePricingKnown && bandwidthPricingKnown;
	const maxTotalUsd = pricingComplete
		? maxRuntimeUsd +
			bandwidthReserveUsd +
			(bandwidthDownloadUsd ?? 0) +
			(bandwidthUploadUsd ?? 0)
		: null;
	const notes = [
		"GPU and storage are capped at the configured test window.",
		"Cold-start estimate includes the pinned container image and the complete model repository as a conservative upper bound.",
		"Reference uploads and generated-output downloads are zero unless the caller supplies their expected GB.",
	];
	if (!storagePricingKnown) {
		notes.push(
			"Storage pricing was not present in the offer; verify it before rental.",
		);
	}
	if (!bandwidthPricingKnown) {
		notes.push(
			"Download and upload bandwidth pricing is incomplete; it is not treated as free and the rental gate must remain closed.",
		);
	}

	return {
		gpuHourlyUsd,
		storageHourlyUsd,
		bandwidthReserveUsd,
		bandwidthDownloadGb,
		bandwidthUploadGb,
		bandwidthDownloadUsd,
		bandwidthUploadUsd,
		bandwidthDownloadCostPerGbUsd: bandwidthRates.downUsdPerGb,
		bandwidthUploadCostPerGbUsd: bandwidthRates.upUsdPerGb,
		containerImageDownloadGb,
		modelDownloadGb,
		bandwidthDownCostPerTbUsd,
		bandwidthUpCostPerTbUsd,
		bandwidthPricingKnown,
		maxRuntimeMinutes,
		maxRuntimeUsd,
		maxTotalUsd,
		budgetUsd: VASTAI_POLICY.maxTestBudgetUsd,
		withinBudget:
			pricingComplete &&
			maxTotalUsd !== null &&
			maxTotalUsd <= VASTAI_POLICY.maxTestBudgetUsd,
		storagePricingKnown,
		notes,
	};
}
