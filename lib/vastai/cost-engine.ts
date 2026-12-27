import type { VastAiCostSnapshot } from "./types";

export type StopDestroyComparison = {
	stopCostForHours: number;
	bandwidthDownloadUsd: number;
	destroyAndProvisionCost: number;
	recommended: "stop" | "destroy";
	reason: string;
};

export type LifecycleCostComparison = {
	ephemeralUsd: number;
	stopUsd: number;
	persistentUsd: number;
	recommended: "ephemeral" | "stop" | "persistent";
	modelColdStartUsd: number;
};

/** Compares one batch plus a known reuse window without treating unknown rates as zero. */
export function compareLifecycleModes(input: {
	gpuHourlyUsd: number;
	storageHourlyUsd: number;
	batchRuntimeHours: number;
	reuseAfterHours: number;
	modelLoadSeconds: number;
	modelDownloadGb: number;
	bandwidthDownloadUsdPerGb: number;
}): LifecycleCostComparison {
	const gpu = Math.max(0, input.gpuHourlyUsd);
	const storage = Math.max(0, input.storageHourlyUsd);
	const runHours = Math.max(0, input.batchRuntimeHours);
	const reuseHours = Math.max(0, input.reuseAfterHours);
	const modelColdStartUsd =
		(Math.max(0, input.modelLoadSeconds) / 3600) * gpu +
		Math.max(0, input.modelDownloadGb) *
			Math.max(0, input.bandwidthDownloadUsdPerGb);
	const ephemeralUsd = runHours * (gpu + storage) + modelColdStartUsd;
	const stopUsd = runHours * gpu + (runHours + reuseHours) * storage;
	const persistentUsd = (runHours + reuseHours) * (gpu + storage);
	const costs = {
		ephemeral: ephemeralUsd,
		stop: stopUsd,
		persistent: persistentUsd,
	} as const;
	const recommended = (Object.entries(costs).toSorted(
		(left, right) => left[1] - right[1],
	)[0]?.[0] ?? "ephemeral") as LifecycleCostComparison["recommended"];
	return {
		ephemeralUsd,
		stopUsd,
		persistentUsd,
		recommended,
		modelColdStartUsd,
	};
}

export function compareStopWithDestroy(input: {
	storageHourlyUsd: number;
	provisioningUsd?: number;
	modelLoadSeconds?: number;
	modelDownloadGb?: number;
	bandwidthDownloadUsdPerGb?: number;
	gpuHourlyUsd: number;
	nextRunAfterHours: number;
}): StopDestroyComparison {
	const stopCostForHours =
		Math.max(0, input.storageHourlyUsd) * Math.max(0, input.nextRunAfterHours);
	const bandwidthDownloadUsd =
		Math.max(0, input.modelDownloadGb ?? 0) *
		Math.max(0, input.bandwidthDownloadUsdPerGb ?? 0);
	const destroyAndProvisionCost =
		Math.max(0, input.provisioningUsd ?? 0) +
		(Math.max(0, input.modelLoadSeconds ?? 0) / 3600) *
			Math.max(0, input.gpuHourlyUsd) +
		bandwidthDownloadUsd;
	const recommended =
		stopCostForHours <= destroyAndProvisionCost ? "stop" : "destroy";
	return {
		stopCostForHours,
		bandwidthDownloadUsd,
		destroyAndProvisionCost,
		recommended,
		reason:
			recommended === "stop"
				? "Retaining storage is cheaper than provisioning and reloading for the next run."
				: "Destroying is cheaper than retaining storage until the next run.",
	};
}

export function costPerImage(snapshot: VastAiCostSnapshot): number | null {
	return snapshot.generatedImages > 0
		? (snapshot.gpuUsd +
				snapshot.storageUsd +
				snapshot.bandwidthUsd +
				snapshot.provisioningUsd +
				snapshot.idleUsd) /
				snapshot.generatedImages
		: null;
}

export function costPerAcceptedImage(
	snapshot: VastAiCostSnapshot,
): number | null {
	return snapshot.acceptedImages > 0
		? (snapshot.gpuUsd +
				snapshot.storageUsd +
				snapshot.bandwidthUsd +
				snapshot.provisioningUsd +
				snapshot.idleUsd) /
				snapshot.acceptedImages
		: null;
}
