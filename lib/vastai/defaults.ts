export const VASTAI_DEFAULT_QUERY =
	"gpu_name=RTX_3060 num_gpus=1 gpu_ram>=12 cpu_ram>=32 disk_space>=45 reliability>=0.99 verified=true rentable=true dph_total<=0.09";

export const VASTAI_DEFAULTS = {
	provider: "vastai",
	model: "FLUX.2 Klein 4B Distilled",
	operationMode: "ephemeral" as const,
	rentalMode: "manual" as const,
	gpuName: "RTX 3060",
	numGpus: 1,
	minGpuRamGb: 12,
	minCpuRamGb: 32,
	minReliability: 0.99,
	maxHourlyPriceUsd: 0.09,
	diskGb: 45,
	resolution: "1024x576",
	steps: 4,
	batchSize: 1,
	autoStart: true,
	autoStop: true,
	idleTimeoutMinutes: 5,
	maxConcurrentInstances: 1,
	dailyBudgetUsd: 5,
	maxRuntimeMinutes: 120,
	bandwidthBudgetUsd: 0,
	maxReferenceImages: 3,
	maxConcurrency: 1,
	maxRetriesPerImage: 2,
} as const;
