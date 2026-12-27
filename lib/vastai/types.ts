export type VastAiInstanceStatus =
	| "created"
	| "loading"
	| "running"
	| "stopped"
	| "frozen"
	| "exited"
	| "rebooting"
	| "unknown"
	| "offline"
	| string
	| null;

export type VastAiUser = {
	id?: number;
	email?: string;
	username?: string;
	balance?: number;
	credit?: number;
	can_pay?: boolean;
	has_billing?: boolean;
	[key: string]: unknown;
};

export type VastAiInstance = {
	id?: number;
	actual_status?: VastAiInstanceStatus;
	status_msg?: string;
	gpu_name?: string;
	gpu_ram?: number;
	cpu_ram?: number;
	num_gpus?: number;
	dph_total?: number;
	dph_base?: number;
	start_date?: number | string;
	label?: string;
	public_ipaddr?: string;
	ports?: Record<
		string,
		Array<{ HostIp?: string; HostPort?: string | number }> | unknown
	>;
	direct_port_start?: number;
	direct_port_end?: number;
	[key: string]: unknown;
};

export type VastAiOffer = {
	id: number;
	gpu_name?: string;
	gpu_ram?: number;
	cpu_ram?: number;
	num_gpus?: number;
	reliability?: number;
	dph_total?: number;
	storage_cost?: number;
	storage_total_cost?: number;
	storage_hourly_cost?: number;
	storage_cost_per_gb?: number;
	bandwidth_cost?: number;
	inet_down_cost?: number;
	inet_up_cost?: number;
	inet_down_cost_per_tb?: number;
	inet_up_cost_per_tb?: number;
	internet_down_cost_per_tb?: number;
	internet_up_cost_per_tb?: number;
	verification?: string | null;
	vericode?: number;
	is_vm_deverified?: boolean | null;
	disk_space?: number;
	geolocation?: string;
	verified?: boolean | null;
	rentable?: boolean;
	direct_port_count?: number;
	[key: string]: unknown;
};

export type VastAiConnectionStatus = {
	connected: boolean;
	user: VastAiUser | null;
	instances: VastAiInstance[];
	deployment?: { ready: boolean; missing: string[] };
	error?: string;
	checkedAt: string;
};

export type VastAiOfferSummary = {
	query: string;
	profileId: string;
	offers: VastAiOffer[];
	bestOffer: VastAiOffer | null;
	estimatedMaxCostUsd: number | null;
};

export type VastAiBandwidthWorkload = {
	containerImageDownloadGb?: number;
	modelDownloadGb?: number;
	referenceUploadGb?: number;
	generatedOutputDownloadGb?: number;
};

export const VASTAI_OPERATION_MODES = [
	"persistent",
	"stop",
	"ephemeral",
	"smart-auto",
] as const;

export type VastAiOperationMode = (typeof VASTAI_OPERATION_MODES)[number];

/** Calibration is a one-run, explicitly authorized exception to the production benchmark gate. */
export type VastAiWorkerMode = "production" | "calibration";

export const VASTAI_RENTAL_MODES = ["manual", "auto-approved"] as const;

export type VastAiRentalMode = (typeof VASTAI_RENTAL_MODES)[number];

export type VastAiJobStatus =
	| "queued"
	| "running"
	| "succeeded"
	| "failed"
	| "review-required";

export type VastAiImageJob = {
	jobId: string;
	projectId: string;
	sceneId: string;
	prompt: string;
	referenceAssetIds: string[];
	status: VastAiJobStatus;
	attempt: number;
	maxAttempts: number;
	error?: string;
	outputSha256?: string;
	downloadVerified?: boolean;
};

export type VastAiLifecyclePlan = {
	mode: VastAiOperationMode;
	autoDestroy: boolean;
	cleanupAction: "keep-running" | "stop" | "destroy";
	requiresDownloadVerification: boolean;
	requiresNoPendingJobs: boolean;
};

export type VastAiQualityMetrics = {
	technicalSuccess: boolean;
	visualQualityPass: boolean | null;
	characterConsistency: number | null;
	backgroundConsistency: number | null;
	styleConsistency: number | null;
	promptAdherence: number | null;
	duplicate: boolean;
	failureReason?: string;
};

export type VastAiCostSnapshot = {
	gpuUsd: number;
	storageUsd: number;
	bandwidthUsd: number;
	provisioningUsd: number;
	modelLoadingSeconds: number;
	idleUsd: number;
	generatedImages: number;
	acceptedImages: number;
	videoCount: number;
};
