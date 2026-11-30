import { statfsSync } from "node:fs";
import os from "node:os";
import PQueue from "p-queue";

const BYTES_PER_MIB = 1024 * 1024;

/** One heavy local job at a time keeps the editor responsive on Oracle A1. */
export const HEAVY_JOB_CONCURRENCY = 1;
export const DEFAULT_MIN_FREE_MEMORY_BYTES = 256 * BYTES_PER_MIB;
export const DEFAULT_MIN_FREE_DISK_BYTES = 512 * BYTES_PER_MIB;

export type ResourceSnapshot = {
	freeMemoryBytes: number;
	freeDiskBytes: number | null;
};

export type ResourceLimits = {
	minFreeMemoryBytes?: number;
	minFreeDiskBytes?: number;
};

const heavyJobs = new PQueue({ concurrency: HEAVY_JOB_CONCURRENCY });

/** Read host resources without exposing environment variables or credentials. */
export function readResourceSnapshot(root = process.cwd()): ResourceSnapshot {
	let freeDiskBytes: number | null = null;
	try {
		const filesystem = statfsSync(root);
		freeDiskBytes = filesystem.bavail * filesystem.bsize;
	} catch {
		// Some constrained runtimes do not expose statfs; memory remains fail-closed.
	}
	return { freeMemoryBytes: os.freemem(), freeDiskBytes };
}

/** Refuse a heavy operation when the host cannot safely complete it. */
export function assertResourceEnvelope(
	snapshot = readResourceSnapshot(),
	limits: ResourceLimits = {},
): void {
	const minFreeMemoryBytes =
		limits.minFreeMemoryBytes ?? DEFAULT_MIN_FREE_MEMORY_BYTES;
	const minFreeDiskBytes =
		limits.minFreeDiskBytes ?? DEFAULT_MIN_FREE_DISK_BYTES;
	if (snapshot.freeMemoryBytes < minFreeMemoryBytes) {
		throw new Error(
			`Heavy job refused: only ${snapshot.freeMemoryBytes} free bytes are available`,
		);
	}
	if (
		snapshot.freeDiskBytes !== null &&
		snapshot.freeDiskBytes < minFreeDiskBytes
	) {
		throw new Error(
			`Heavy job refused: only ${snapshot.freeDiskBytes} free disk bytes are available`,
		);
	}
}

/** Serialize media and Codex work through one bounded process-local gate. */
export function runExclusiveHeavyJob<T>(task: () => Promise<T>): Promise<T> {
	return heavyJobs.add(async () => {
		assertResourceEnvelope();
		return task();
	}) as Promise<T>;
}
