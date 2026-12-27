import { describe, expect, it } from "vitest";
import {
	canCleanupTemporaryWorker,
	estimateEphemeralDisk,
	isVerifiedLocalDownload,
} from "../storage-policy";

describe("Vast.ai temporary worker storage policy", () => {
	it("produces the conservative 45 GB Ephemeral recommendation offline", () => {
		const estimate = estimateEphemeralDisk();
		expect(estimate.minimumSafeDiskGb).toBe(41);
		expect(estimate.recommendedDiskGb).toBe(45);
		expect(estimate.confidence).toBe("offline-estimate");
	});

	it("requires a verified local checksum before remote cleanup", () => {
		const digest = "a".repeat(64);
		expect(
			isVerifiedLocalDownload({
				localPathExists: true,
				expectedSha256: digest,
				actualSha256: digest,
			}),
		).toBe(true);
		expect(
			canCleanupTemporaryWorker({
				pendingJobs: 0,
				receipts: [
					{
						localPathExists: true,
						expectedSha256: digest,
						actualSha256: digest,
					},
				],
			}),
		).toBe(true);
		expect(
			canCleanupTemporaryWorker({
				pendingJobs: 0,
				receipts: [
					{
						localPathExists: false,
						expectedSha256: digest,
						actualSha256: digest,
					},
				],
			}),
		).toBe(false);
		expect(
			canCleanupTemporaryWorker({
				pendingJobs: 1,
				receipts: [
					{
						localPathExists: true,
						expectedSha256: digest,
						actualSha256: digest,
					},
				],
			}),
		).toBe(false);
	});
});
