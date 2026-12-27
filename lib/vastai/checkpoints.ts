import type { VastAiImageJob, VastAiJobStatus } from "./types";

export const VASTAI_CHECKPOINT_VERSION = "vastai-checkpoint.v2.1" as const;

export type VastAiJobCheckpoint = Pick<
	VastAiImageJob,
	"jobId" | "projectId" | "sceneId" | "status" | "attempt" | "error"
> & {
	outputSha256?: string;
	downloadVerified?: boolean;
};

export type VastAiProductionCheckpoint = {
	version: typeof VASTAI_CHECKPOINT_VERSION;
	projectId: string;
	jobs: VastAiJobCheckpoint[];
};

const terminalStatuses = new Set<VastAiJobStatus>([
	"succeeded",
	"review-required",
]);

/** Serialize only job state that is safe to persist and resume after a restart. */
export function checkpointForJobs(
	projectId: string,
	jobs: readonly VastAiImageJob[],
): VastAiProductionCheckpoint {
	return {
		version: VASTAI_CHECKPOINT_VERSION,
		projectId,
		jobs: jobs.map(
			({
				jobId,
				projectId: jobProjectId,
				sceneId,
				status,
				attempt,
				error,
			}) => ({
				jobId,
				projectId: jobProjectId,
				sceneId,
				status,
				attempt,
				...(error ? { error } : {}),
			}),
		),
	};
}

/**
 * Rehydrates a newly planned batch without resubmitting completed work. Jobs
 * absent from the checkpoint remain queued; failed jobs may be retried within
 * their own max-attempt limit.
 */
export function resumeJobs(
	jobs: readonly VastAiImageJob[],
	checkpoint: VastAiProductionCheckpoint | null | undefined,
): VastAiImageJob[] {
	if (!checkpoint || checkpoint.version !== VASTAI_CHECKPOINT_VERSION)
		return [...jobs];
	if (checkpoint.projectId !== jobs[0]?.projectId && jobs.length > 0)
		throw new Error("Checkpoint project does not match the production plan");
	const prior = new Map(checkpoint.jobs.map((job) => [job.jobId, job]));
	return jobs.map((job) => {
		const saved = prior.get(job.jobId);
		if (!saved) return job;
		return {
			...job,
			status: saved.status,
			attempt: saved.attempt,
			...(saved.error ? { error: saved.error } : {}),
		};
	});
}

export function jobsNeedingSubmission(
	jobs: readonly VastAiImageJob[],
): VastAiImageJob[] {
	return jobs.filter((job) => !terminalStatuses.has(job.status));
}

export function hasDuplicateJobIds(jobs: readonly VastAiImageJob[]): boolean {
	return new Set(jobs.map((job) => job.jobId)).size !== jobs.length;
}
