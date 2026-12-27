/**
 * Offline storage audit and safety gates for Temporary GPU Workers.
 *
 * The authorized benchmark archive did not contain Docker overlay sizes or a
 * `df`/`du` trace from the worker. Values below are therefore evidence-based
 * estimates, not a claim that a 32 GB volume has been live-validated.
 */
export const VASTAI_STORAGE_AUDIT = {
	containerImage: {
		image: "vastai/comfy:v0.50.0-cuda-13.2-py312",
		digest:
			"sha256:5b99dcfcf266b93772ac0f40d2188e185975acfd3e69209f005794fb20e7b10e",
		compressedGiB: 7.91,
		compressedLayerCount: 37,
		unpackedGiB: null,
	},
	modelRepository: {
		repository: "three pinned ComfyUI model sources",
		revision: "per-file revisions in deployment-template.ts",
		selectedBundleDecimalGb: 12.451820124,
		selectedBundleGiB: 11.5967,
		defaultVariant: "FP8",
		defaultFiles: [
			"diffusion_models/flux-2-klein-4b-fp8.safetensors",
			"text_encoders/qwen_3_4b.safetensors",
			"vae/flux2-vae.safetensors",
		],
	},
	localBenchmarkArchiveMiB: 316.79,
	remoteDiskTraceCaptured: false,
} as const;

export const VASTAI_EPHEMERAL_STORAGE_POLICY = {
	hardMinimumDiskGb: 32,
	recommendedDiskGb: 45,
	safetyHeadroomGb: 10,
	defaultMode: "ephemeral",
	remoteRetention: "none-after-verified-download",
} as const;

/** Decimal GB values used for billing estimates (Vast.ai invoices in GB/TB). */
export const VASTAI_BANDWIDTH_WORKLOAD = {
	containerImageDownloadGb: 8.493317514,
	modelRepositoryUpperBoundDownloadGb: 12.451820124,
	defaultColdStartDownloadGb: 20.945137638,
	benchmarkInvoiceDownloadGb: 20.7,
	benchmarkLocalArtifactMiB: 316.79,
	defaultReferenceUploadGb: 0,
	defaultGeneratedOutputDownloadGb: 0,
} as const;

export type EphemeralDiskEstimate = {
	containerImageGiB: number;
	selectedModelGiB: number;
	comfyRuntimeGiB: number;
	temporaryFilesGiB: number;
	outputWorkingSetGiB: number;
	safetyHeadroomGiB: number;
	minimumSafeDiskGb: number;
	recommendedDiskGb: number;
	confidence: "offline-estimate";
};

const ceilTo = (value: number, step: number) => Math.ceil(value / step) * step;

/**
 * Uses the selected, pinned FP8 bundle as the model working-set estimate until
 * a worker-side `du` trace is available.
 */
export function estimateEphemeralDisk(
	input: Partial<{
		containerImageGiB: number;
		selectedModelGiB: number;
		comfyRuntimeGiB: number;
		temporaryFilesGiB: number;
		outputWorkingSetGiB: number;
		safetyHeadroomGiB: number;
	}> = {},
): EphemeralDiskEstimate {
	const estimate = {
		containerImageGiB:
			input.containerImageGiB ??
			VASTAI_STORAGE_AUDIT.containerImage.compressedGiB,
		selectedModelGiB:
			input.selectedModelGiB ??
			VASTAI_STORAGE_AUDIT.modelRepository.selectedBundleGiB,
		comfyRuntimeGiB: input.comfyRuntimeGiB ?? 8,
		temporaryFilesGiB: input.temporaryFilesGiB ?? 2,
		outputWorkingSetGiB: input.outputWorkingSetGiB ?? 1,
		safetyHeadroomGiB:
			input.safetyHeadroomGiB ??
			VASTAI_EPHEMERAL_STORAGE_POLICY.safetyHeadroomGb,
	};
	const rawGiB = Object.values(estimate).reduce((sum, value) => sum + value, 0);
	const minimumSafeDiskGb = Math.ceil(rawGiB);
	const recommendedDiskGb = Math.max(
		VASTAI_EPHEMERAL_STORAGE_POLICY.recommendedDiskGb,
		ceilTo(minimumSafeDiskGb, 5),
	);
	return {
		...estimate,
		minimumSafeDiskGb,
		recommendedDiskGb,
		confidence: "offline-estimate",
	};
}

export type LocalDownloadReceipt = {
	localPathExists: boolean;
	expectedSha256: string;
	actualSha256: string;
};

const sha256 = /^[a-f0-9]{64}$/i;

export function isVerifiedLocalDownload(
	receipt: LocalDownloadReceipt,
): boolean {
	return (
		receipt.localPathExists &&
		sha256.test(receipt.expectedSha256) &&
		sha256.test(receipt.actualSha256) &&
		receipt.expectedSha256.toLowerCase() === receipt.actualSha256.toLowerCase()
	);
}

/** Remote output/reference deletion is allowed only after every local receipt is valid. */
export function canCleanupTemporaryWorker(input: {
	pendingJobs: number;
	receipts: readonly LocalDownloadReceipt[];
}): boolean {
	return (
		input.pendingJobs === 0 &&
		input.receipts.length > 0 &&
		input.receipts.every(isVerifiedLocalDownload)
	);
}
