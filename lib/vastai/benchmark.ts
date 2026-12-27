export const VASTAI_BENCHMARK_CASES = [
	{ id: "text-to-image", label: "Text-to-Image", references: 0, variants: 10 },
	{
		id: "one-reference",
		label: "One reference image",
		references: 1,
		variants: 10,
	},
	{
		id: "two-references",
		label: "Two reference images",
		references: 2,
		variants: 10,
	},
	{
		id: "three-references",
		label: "Three reference images",
		references: 3,
		variants: 10,
	},
	{
		id: "multiple-characters",
		label: "Multiple characters",
		references: 3,
		variants: 1,
	},
	{
		id: "camera-angle",
		label: "Camera-angle changes",
		references: 2,
		variants: 2,
	},
	{ id: "expression", label: "Expression changes", references: 2, variants: 2 },
	{
		id: "same-setting",
		label: "Keep the same setting",
		references: 3,
		variants: 3,
	},
	{
		id: "batch-100",
		label: "Batch of 100 images",
		references: 3,
		variants: 100,
	},
] as const;

export type VastAiBenchmarkCase = (typeof VASTAI_BENCHMARK_CASES)[number];

export type VastAiBenchmarkManifest = {
	status: "not-run" | "completed";
	resolution: { width: 1024; height: 576 };
	steps: 4;
	model: "black-forest-labs/FLUX.2-klein-4B";
	modelVariant: "Distilled FP8";
	cases: readonly VastAiBenchmarkCase[];
	measurements: readonly {
		id: string;
		status: "passed" | "failed" | "not-run";
		count?: number;
		generationMeanMs?: number;
		generationP95Ms?: number;
		wallMeanMs?: number;
		wallP95Ms?: number;
		peakGpuMiB?: number;
		note?: string;
	}[];
	bandwidthAudit: {
		invoiceDownloadGb: 20.7;
		invoiceUploadGb: 0.6;
		invoiceDownloadUsd: 1.104;
		invoiceUploadUsd: 0.033;
		invoiceTotalUsd: 1.568;
		localArtifactMiB: 316.79;
		dominantComponent: "download-bandwidth";
		note: string;
	};
	note: string;
};

export const VASTAI_BENCHMARK_MANIFEST: VastAiBenchmarkManifest = {
	status: "not-run",
	resolution: { width: 1024, height: 576 },
	steps: 4,
	model: "black-forest-labs/FLUX.2-klein-4B",
	modelVariant: "Distilled FP8",
	cases: VASTAI_BENCHMARK_CASES,
	measurements: VASTAI_BENCHMARK_CASES.map((testCase) => ({
		id: testCase.id,
		status: "not-run" as const,
		count: 0,
	})),
	bandwidthAudit: {
		invoiceDownloadGb: 20.7,
		invoiceUploadGb: 0.6,
		invoiceDownloadUsd: 1.104,
		invoiceUploadUsd: 0.033,
		invoiceTotalUsd: 1.568,
		localArtifactMiB: 316.79,
		dominantComponent: "download-bandwidth",
		note: "Historical invoice data, not a live packet trace. The prior artifacts reference Base FP8, so they are not used as Distilled quality or throughput results.",
	},
	note: "The prior instance artifacts referenced the Base FP8 checkpoint. They remain historical billing evidence but are not accepted as a Distilled benchmark. This 40-image acceptance run must be completed on the pinned Distilled FP8 worker before production use.",
};
