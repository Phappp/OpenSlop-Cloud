import type { VastAiInstance, VastAiInstanceStatus } from "./types";
import { VASTAI_POLICY } from "./policy";

export const MANAGED_INSTANCE_LABEL_PREFIX = "openslop-";

/** Only instances created by the OpenSlop rental flow may be mutated by cleanup. */
export function isManagedInstance(
	instance: VastAiInstance,
	instanceId: number,
): boolean {
	return (
		instance.id === instanceId &&
		typeof instance.label === "string" &&
		instance.label.startsWith(MANAGED_INSTANCE_LABEL_PREFIX)
	);
}

export function findManagedInstance(
	instances: readonly VastAiInstance[],
	instanceId: number,
): VastAiInstance | null {
	return (
		instances.find((instance) => isManagedInstance(instance, instanceId)) ??
		null
	);
}

export type VastAiRecoveryAction =
	| "wait"
	| "poll"
	| "retry-on-different-offer"
	| "stop-after-idle"
	| "destroy-and-retry"
	| "manual-review";

export function recoveryAction(
	status: VastAiInstanceStatus,
	queueRemaining: number,
	lastActivityAt: number | null,
	now = Date.now(),
): VastAiRecoveryAction {
	if (["exited", "offline", "unknown"].includes(status ?? ""))
		return "destroy-and-retry";
	if (["created", "loading", "rebooting"].includes(status ?? "")) return "poll";
	if (status === "running" && queueRemaining === 0 && lastActivityAt !== null) {
		const idleMs = now - lastActivityAt;
		if (idleMs >= VASTAI_POLICY.idleTimeoutMinutes * 60_000)
			return "stop-after-idle";
	}
	if (status === "stopped" || status === "frozen") return "manual-review";
	return "wait";
}

export async function withRetry<T>(
	operation: (attempt: number) => Promise<T>,
	options: { maxAttempts?: number; delayMs?: number } = {},
): Promise<T> {
	const maxAttempts = options.maxAttempts ?? 2;
	let lastError: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
		try {
			return await operation(attempt);
		} catch (error) {
			lastError = error;
			if (attempt === maxAttempts) break;
			await new Promise((resolve) =>
				setTimeout(resolve, options.delayMs ?? 1_000),
			);
		}
	}
	throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
