import { describe, expect, it } from "vitest";
import {
	assertResourceEnvelope,
	HEAVY_JOB_CONCURRENCY,
	runExclusiveHeavyJob,
} from "../resource-policy";

describe("resource policy", () => {
	it("keeps heavy work serialized", async () => {
		expect(HEAVY_JOB_CONCURRENCY).toBe(1);
		let active = 0;
		let maximum = 0;
		const task = async () => {
			active += 1;
			maximum = Math.max(maximum, active);
			await new Promise((resolve) => setTimeout(resolve, 1));
			active -= 1;
		};

		await Promise.all([runExclusiveHeavyJob(task), runExclusiveHeavyJob(task)]);
		expect(maximum).toBe(1);
	});

	it("fails closed for an exhausted resource envelope", () => {
		expect(() =>
			assertResourceEnvelope({
				freeMemoryBytes: 1,
				freeDiskBytes: 1,
			}),
		).toThrow("Heavy job refused");
	});
});
