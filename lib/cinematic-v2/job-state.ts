import type { V2Job } from "./contracts";

export type V2JobState = V2Job["state"];
export type V2StageState =
	| "PENDING"
	| "RUNNING"
	| "SUCCEEDED"
	| "FAILED_RETRYABLE"
	| "FAILED_TERMINAL"
	| "SKIPPED"
	| "STALE"
	| "CANCELLED";

const allowedTransitions: Record<V2JobState, readonly V2JobState[]> = {
	DRAFT: ["PLANNED", "CANCELLED"],
	PLANNED: ["QUEUED", "CANCELLED"],
	QUEUED: ["RUNNING", "CANCELLED"],
	RUNNING: ["REVIEW_REQUIRED", "SUCCEEDED", "FAILED", "CANCELLED"],
	REVIEW_REQUIRED: ["SUCCEEDED", "FAILED", "CANCELLED"],
	SUCCEEDED: [],
	FAILED: ["QUEUED", "CANCELLED"],
	CANCELLED: [],
};

export function canTransitionJob(from: V2JobState, to: V2JobState): boolean {
	return from === to || allowedTransitions[from].includes(to);
}

export function assertJobTransition(from: V2JobState, to: V2JobState): void {
	if (!canTransitionJob(from, to))
		throw new Error(`Invalid V2 job transition ${from} -> ${to}`);
}

export function nextAttempt(attempt: number, retryable: boolean): number {
	if (!Number.isInteger(attempt) || attempt < 1)
		throw new Error("Attempt must be a positive integer");
	if (!retryable) return attempt;
	return attempt + 1;
}

export function isRetryableError(code: string): boolean {
	return new Set([
		"PROVIDER_UNAVAILABLE",
		"RESOURCE_LIMIT",
		"DISK_FULL",
		"RENDER_TIMEOUT",
	]).has(code);
}
