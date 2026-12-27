import type {
	VastAiImageJob,
	VastAiLifecyclePlan,
	VastAiOperationMode,
} from "./types";

export function lifecyclePlan(
	mode: VastAiOperationMode,
	autoDestroy = mode === "ephemeral" || mode === "smart-auto",
): VastAiLifecyclePlan {
	return {
		mode,
		autoDestroy: (mode === "ephemeral" || mode === "smart-auto") && autoDestroy,
		cleanupAction:
			mode === "persistent"
				? "keep-running"
				: mode === "stop"
					? "stop"
					: "destroy",
		requiresDownloadVerification: mode === "ephemeral",
		requiresNoPendingJobs: mode !== "persistent",
	};
}

export function hasPendingJobs(jobs: readonly VastAiImageJob[]): boolean {
	return jobs.some(
		(job) => job.status === "queued" || job.status === "running",
	);
}

export function assertAutoDestroySafe(input: {
	mode: VastAiOperationMode;
	jobs: readonly VastAiImageJob[];
	downloadsVerified: boolean;
	checksumsValid: boolean;
}): void {
	const plan = lifecyclePlan(input.mode);
	if (!plan.autoDestroy) return;
	if (plan.requiresNoPendingJobs && hasPendingJobs(input.jobs))
		throw new Error("Cannot destroy a Vast.ai instance while jobs are pending");
	if (plan.requiresDownloadVerification && !input.downloadsVerified)
		throw new Error(
			"Cannot destroy before all generated assets are downloaded",
		);
	if (plan.requiresDownloadVerification && !input.checksumsValid)
		throw new Error(
			"Cannot destroy before downloaded asset checksums are valid",
		);
}
