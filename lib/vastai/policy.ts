import type { VastAiOffer } from "./types";
import { VASTAI_BANDWIDTH_WORKLOAD } from "./storage-policy";

export const VASTAI_GPU_PROFILES = [
	{
		id: "rtx-3060",
		gpuName: "RTX 3060",
		queryGpuName: "RTX_3060",
		role: "preferred",
		maxHourlyPriceUsd: 0.09,
		minGpuRamGb: 12,
	},
	{
		id: "rtx-3090",
		gpuName: "RTX 3090",
		queryGpuName: "RTX_3090",
		role: "fallback",
		maxHourlyPriceUsd: 0.2,
		minGpuRamGb: 24,
	},
] as const;

export type VastAiGpuProfile = (typeof VASTAI_GPU_PROFILES)[number];

export const VASTAI_POLICY = {
	minSystemRamGb: 32,
	// Offline storage audit: 45 GB is the rounded working size for the pinned
	// FP8 bundle plus the captured image size, runtime allowance and headroom.
	// The deployment preflight still rejects a host below 32 GB as a hard floor.
	diskGb: 45,
	hardMinimumDiskGb: 32,
	minReliability: 0.99,
	verifiedOnly: true,
	storagePricingRequired: true,
	bandwidthPricingRequired: true,
	rentalType: "on-demand",
	numGpus: 1,
	maxConcurrentInstances: 1,
	maxTestBudgetUsd: 0.5,
	maxTestRuntimeMinutes: 120,
	idleTimeoutMinutes: 5,
	resolution: { width: 1024, height: 576 },
	steps: 4,
	model: "black-forest-labs/FLUX.2-klein-4B",
	// Pinned to the image used by the verified RTX 3060 benchmark. Do not use
	// an automatic tag here: a moving ComfyUI/CUDA image invalidates the
	// compatibility and VRAM measurements that the production policy relies on.
	image: "vastai/comfy:v0.50.0-cuda-13.2-py312",
} as const;

export type VastAiOfferCheck = {
	eligible: boolean;
	reasons: string[];
};

export type VastAiVerificationState =
	| "verified"
	| "unverified"
	| "deverified"
	| "unknown"
	| "conflict";

export type VastAiVerification = {
	state: VastAiVerificationState;
	evidence: string[];
};

/**
 * Vast has exposed both a boolean `verified` field and the newer
 * `verification` status string. `is_vm_deverified` is a negative signal, not
 * proof of verification when it is false. Conflicting signals fail closed.
 */
export function normalizeOfferVerification(
	offer: VastAiOffer,
): VastAiVerification {
	const evidence: string[] = [];
	const signals: VastAiVerificationState[] = [];
	const status =
		typeof offer.verification === "string"
			? offer.verification.trim().toLowerCase()
			: null;
	if (
		status === "verified" ||
		status === "unverified" ||
		status === "deverified"
	) {
		signals.push(status);
		evidence.push(`verification=${status}`);
	} else if (status !== null) {
		evidence.push(`verification=${status}`);
	}
	if (typeof offer.verified === "boolean") {
		signals.push(offer.verified ? "verified" : "unverified");
		evidence.push(`verified=${offer.verified}`);
	}
	if (offer.is_vm_deverified === true) {
		signals.push("deverified");
		evidence.push("is_vm_deverified=true");
	} else if (offer.is_vm_deverified === false) {
		evidence.push("is_vm_deverified=false");
	}
	const states = [...new Set(signals)];
	if (states.length > 1) return { state: "conflict", evidence };
	return { state: states[0] ?? "unknown", evidence };
}

function numberValue(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ramGb(value: number | null): number | null {
	if (value === null) return null;
	// Vast's raw offer payload reports memory-sized fields in MB, while the
	// marketplace policy and search filters express them as decimal GB. Keep
	// small fixture/query values (already expressed as GB) unchanged.
	return value > 256 ? value / 1_000 : value;
}

export function offerBandwidthRates(offer: VastAiOffer): {
	downUsdPerGb: number | null;
	upUsdPerGb: number | null;
} {
	// Vast exposes `inet_*_cost` as USD/GB on current offer payloads. Older
	// payloads may only expose the corresponding USD/TB field.
	const down =
		numberValue(offer.inet_down_cost) ??
		(numberValue(
			offer.inet_down_cost_per_tb ?? offer.internet_down_cost_per_tb,
		) === null
			? null
			: (numberValue(
					offer.inet_down_cost_per_tb ?? offer.internet_down_cost_per_tb,
				) as number) / 1_000);
	const up =
		numberValue(offer.inet_up_cost) ??
		(numberValue(offer.inet_up_cost_per_tb ?? offer.internet_up_cost_per_tb) ===
		null
			? null
			: (numberValue(
					offer.inet_up_cost_per_tb ?? offer.internet_up_cost_per_tb,
				) as number) / 1_000);
	return {
		downUsdPerGb: down,
		upUsdPerGb: up,
	};
}

export function buildOfferQuery(profile: VastAiGpuProfile): string {
	return [
		`gpu_name=${profile.queryGpuName}`,
		`num_gpus=${VASTAI_POLICY.numGpus}`,
		`gpu_ram>=${profile.minGpuRamGb}`,
		`cpu_ram>=${VASTAI_POLICY.minSystemRamGb}`,
		`disk_space>=${VASTAI_POLICY.diskGb}`,
		`reliability>=${VASTAI_POLICY.minReliability}`,
		`rentable=true`,
		`dph_total<=${profile.maxHourlyPriceUsd}`,
	].join(" ");
}

export function checkOffer(
	offer: VastAiOffer,
	profile: VastAiGpuProfile,
): VastAiOfferCheck {
	const reasons: string[] = [];
	const gpuRam = ramGb(numberValue(offer.gpu_ram));
	const cpuRam = ramGb(numberValue(offer.cpu_ram));
	const price = numberValue(offer.dph_base) ?? numberValue(offer.dph_total);
	const reliability = numberValue(offer.reliability);

	if (
		offer.gpu_name &&
		!offer.gpu_name.toUpperCase().includes(profile.gpuName)
	) {
		reasons.push(`GPU is not ${profile.gpuName}`);
	}
	if ((offer.num_gpus ?? 1) !== VASTAI_POLICY.numGpus) {
		reasons.push(`requires exactly ${VASTAI_POLICY.numGpus} GPU`);
	}
	if (gpuRam !== null && gpuRam < profile.minGpuRamGb) {
		reasons.push(`GPU RAM is below ${profile.minGpuRamGb} GB`);
	}
	if (cpuRam !== null && cpuRam < VASTAI_POLICY.minSystemRamGb) {
		reasons.push(`system RAM is below ${VASTAI_POLICY.minSystemRamGb} GB`);
	}
	if (price === null || price > profile.maxHourlyPriceUsd) {
		reasons.push(
			`hourly price exceeds $${profile.maxHourlyPriceUsd.toFixed(2)}`,
		);
	}
	if (reliability !== null && reliability < VASTAI_POLICY.minReliability) {
		reasons.push(`reliability is below ${VASTAI_POLICY.minReliability}`);
	}
	const verification = normalizeOfferVerification(offer);
	if (VASTAI_POLICY.verifiedOnly && verification.state !== "verified") {
		reasons.push(
			verification.state === "conflict"
				? "host verification fields conflict"
				: verification.state === "deverified"
					? "host is deverified"
					: verification.state === "unverified"
						? "host is unverified"
						: "host verification is missing or unknown",
		);
	}
	if (offer.rentable === false) reasons.push("offer is not rentable");
	const storagePrice =
		numberValue(offer.storage_total_cost) ??
		numberValue(offer.storage_hourly_cost);
	if (VASTAI_POLICY.storagePricingRequired && storagePrice === null)
		reasons.push("storage pricing is unknown");
	const bandwidthRates = offerBandwidthRates(offer);
	if (
		VASTAI_POLICY.bandwidthPricingRequired &&
		(bandwidthRates.downUsdPerGb === null || bandwidthRates.upUsdPerGb === null)
	) {
		reasons.push("bandwidth pricing is unknown");
	}
	if (
		offer.disk_space !== undefined &&
		offer.disk_space < VASTAI_POLICY.diskGb
	) {
		reasons.push(`disk space is below ${VASTAI_POLICY.diskGb} GB`);
	}

	return { eligible: reasons.length === 0, reasons };
}

export function rankOffers(
	offers: VastAiOffer[],
	profile: VastAiGpuProfile,
	workload: {
		downloadGb?: number;
		uploadGb?: number;
	} = {
		downloadGb: VASTAI_BANDWIDTH_WORKLOAD.defaultColdStartDownloadGb,
	},
): VastAiOffer[] {
	return offers
		.filter((offer) => checkOffer(offer, profile).eligible)
		.toSorted((left, right) => {
			const leftRates = offerBandwidthRates(left);
			const rightRates = offerBandwidthRates(right);
			const leftBandwidth =
				(leftRates.downUsdPerGb ?? Number.POSITIVE_INFINITY) *
					(workload.downloadGb ?? 0) +
				(leftRates.upUsdPerGb ?? Number.POSITIVE_INFINITY) *
					(workload.uploadGb ?? 0);
			const rightBandwidth =
				(rightRates.downUsdPerGb ?? Number.POSITIVE_INFINITY) *
					(workload.downloadGb ?? 0) +
				(rightRates.upUsdPerGb ?? Number.POSITIVE_INFINITY) *
					(workload.uploadGb ?? 0);
			const leftTotal =
				(numberValue(left.dph_base) ??
					numberValue(left.dph_total) ??
					Number.POSITIVE_INFINITY) +
				(numberValue(left.storage_total_cost) ??
					numberValue(left.storage_hourly_cost) ??
					Number.POSITIVE_INFINITY) +
				leftBandwidth;
			const rightTotal =
				(numberValue(right.dph_base) ??
					numberValue(right.dph_total) ??
					Number.POSITIVE_INFINITY) +
				(numberValue(right.storage_total_cost) ??
					numberValue(right.storage_hourly_cost) ??
					Number.POSITIVE_INFINITY) +
				rightBandwidth;
			const totalDelta = leftTotal - rightTotal;
			if (totalDelta !== 0) return totalDelta;
			const reliabilityDelta =
				(right.reliability ?? 0) - (left.reliability ?? 0);
			if (reliabilityDelta !== 0) return reliabilityDelta;
			return (right.gpu_ram ?? 0) - (left.gpu_ram ?? 0);
		});
}

export function bestOffer(
	offers: VastAiOffer[],
	profile: VastAiGpuProfile,
): VastAiOffer | null {
	return rankOffers(offers, profile)[0] ?? null;
}
