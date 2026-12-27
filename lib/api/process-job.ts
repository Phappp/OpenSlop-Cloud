import { validateSpeechJob } from "./project-voice";
import { errorMessage } from "@/lib/errors";
import { isTerminal } from "@/lib/gateway/base";
import { chargedUsd } from "@/lib/providers/base";
import { failIfExpired } from "./job-deadline";
import { getJobHandler } from "./job-handlers";
import { claimJob, loadJobForProcessing, updateJob } from "./jobs";
import type { TypedJobRow } from "./handlers/base";
import { logger } from "./logger";
import {
	processRenderJob,
	type RenderJobDependencies,
	type RenderJob,
} from "./render-job";
import {
	acquireVastAiWorkerLease,
	countPendingVastAiJobs,
} from "@/lib/vastai/worker-manager";
import type { VastAiWorkerMode } from "@/lib/vastai/types";

const PENDING_RETRY_SECONDS = 5;

export type Redelivery = { delaySeconds: number };

export type ProcessJobOptions = {
	vastAiWorkerMode?: VastAiWorkerMode;
	calibrationAuthorized?: boolean;
	calibrationTargetMinutes?: number;
	calibrationReferenceUploadGb?: number;
	calibrationBudgetUsd?: number;
};

/**
 * Drives one delivery of a queued job. Handlers whose provider is still
 * working return `pending`, and the job asks to be redelivered to this same
 * function until it completes or outlives the deadline.
 */
export async function processQueuedJob(
	jobId: string,
	dependencies?: { render?: RenderJobDependencies },
	options: ProcessJobOptions = {},
): Promise<Redelivery | null> {
	const loaded = await loadJobForProcessing(jobId);
	if (!loaded) {
		logger.error({ jobId }, "Dropped a queue message for an unknown job");
		return null;
	}
	// Sequential calibration jobs share a bounded session, including cold start.
	const calibration =
		options.calibrationAuthorized &&
		options.vastAiWorkerMode === "calibration" &&
		loaded.connector_type === "image" &&
		loaded.request?.provider === "vastai";
	const job = await failIfExpired(loaded, calibration ? 60 : undefined);
	if (isTerminal(job.status)) return null;

	if (job.status === "processing" || !(await claimJob(jobId))) {
		throw new Error(`Job ${jobId} is held by another delivery`);
	}

	let outcome;
	let vastLease:
		| Awaited<ReturnType<typeof acquireVastAiWorkerLease>>
		| undefined;
	try {
		try {
			if (job.connector_type === "tts") await validateSpeechJob(job);
			if (
				job.connector_type === "image" &&
				job.request?.provider === "vastai"
			) {
				const { prepareFlux } = await import("@/lib/providers/image/vastai");
				await prepareFlux(job.request as Parameters<typeof prepareFlux>[0]);
				vastLease = await acquireVastAiWorkerLease(
					job.user_id,
					await countPendingVastAiJobs(job.user_id),
					{
						mode: options.vastAiWorkerMode,
						calibrationAuthorized: options.calibrationAuthorized,
						calibrationTargetMinutes: options.calibrationTargetMinutes,
						calibrationReferenceUploadGb: options.calibrationReferenceUploadGb,
						calibrationBudgetUsd: options.calibrationBudgetUsd,
					},
				);
			}
			outcome =
				job.connector_type === "render"
					? await processRenderJob(job as RenderJob, dependencies?.render)
					: await getJobHandler(job.connector_type).process(
							job as TypedJobRow<
								Record<string, unknown>,
								Record<string, unknown>
							>,
						);
		} catch (error) {
			logger.error(error, `Job ${jobId} failed`);
			await updateJob(jobId, {
				status: "failed",
				error: errorMessage(error),
				cost_usd: chargedUsd(error),
			});
			throw error;
		}
		// Persist the terminal/pending state before cleanup. In Ephemeral mode the
		// cleanup guard counts processing jobs; cleaning up first would count this
		// very job and leave the final worker running indefinitely.
		if (outcome.kind === "completed") {
			await updateJob(jobId, {
				status: "completed",
				result: outcome.result,
				cost_usd: outcome.costUsd,
				...(outcome.metadata && { metadata: outcome.metadata }),
			});
			return null;
		}

		await updateJob(jobId, { status: "pending", metadata: outcome.metadata });
		return { delaySeconds: PENDING_RETRY_SECONDS };
	} finally {
		if (vastLease) {
			await vastLease
				.cleanup()
				.catch((error) =>
					logger.error(error, `Vast.ai cleanup failed for job ${jobId}`),
				);
			vastLease.release();
		}
	}
}
