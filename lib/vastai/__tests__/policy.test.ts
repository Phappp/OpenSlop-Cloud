import { describe, expect, it } from "vitest";
import { estimateOfferCost } from "../cost";
import {
	findManagedInstance,
	isManagedInstance,
	recoveryAction,
} from "../lifecycle";
import {
	buildOfferQuery,
	checkOffer,
	normalizeOfferVerification,
	rankOffers,
	VASTAI_GPU_PROFILES,
} from "../policy";

describe("Vast.ai policy", () => {
	it("builds the exact preferred and fallback caps", () => {
		expect(buildOfferQuery(VASTAI_GPU_PROFILES[0])).toContain(
			"dph_total<=0.09",
		);
		expect(buildOfferQuery(VASTAI_GPU_PROFILES[1])).toContain("dph_total<=0.2");
	});

	it("rejects offers that violate the locked guardrails", () => {
		const result = checkOffer(
			{
				id: 1,
				gpu_name: "RTX 3060",
				gpu_ram: 12,
				cpu_ram: 32,
				num_gpus: 1,
				dph_total: 0.091,
				reliability: 0.99,
				verified: true,
				rentable: true,
			},
			VASTAI_GPU_PROFILES[0],
		);
		expect(result.eligible).toBe(false);
	});

	it("interprets Vast.ai RAM payloads in MB while enforcing GB policy", () => {
		const result = checkOffer(
			{
				id: 2,
				gpu_name: "RTX 3060",
				gpu_ram: 12_288,
				cpu_ram: 65_536,
				num_gpus: 1,
				dph_total: 0.08,
				disk_space: 100,
				reliability: 0.995,
				verified: true,
				rentable: true,
				storage_total_cost: 0.001,
				inet_down_cost_per_tb: 53,
				inet_up_cost_per_tb: 53,
			},
			VASTAI_GPU_PROFILES[0],
		);
		expect(result.eligible).toBe(true);
	});

	it("accepts a 32 GB host reported as 32061 MB by the raw offer API", () => {
		const result = checkOffer(
			{
				id: 66205343,
				gpu_name: "RTX 3060",
				gpu_ram: 12_288,
				cpu_ram: 32_061,
				num_gpus: 1,
				dph_total: 0.069,
				disk_space: 285,
				reliability: 0.996,
				verification: "verified",
				is_vm_deverified: false,
				rentable: true,
				storage_total_cost: 0.0023,
				inet_down_cost_per_tb: 2.6667,
				inet_up_cost_per_tb: 4,
			},
			VASTAI_GPU_PROFILES[0],
		);
		expect(result.eligible).toBe(true);
	});

	it("reads direct bandwidth prices as USD per GB", () => {
		const estimate = estimateOfferCost({
			id: 4,
			dph_base: 0.064,
			dph_total: 0.0663,
			storage_total_cost: 0.0023,
			inet_down_cost: 0.0026041666666666665,
			inet_up_cost: 0.00390625,
		});
		expect(estimate.bandwidthDownloadCostPerGbUsd).toBeCloseTo(
			0.0026041667,
			10,
		);
		expect(estimate.gpuHourlyUsd).toBeCloseTo(0.064, 10);
	});

	it("fails closed when the offer does not expose verified-host evidence", () => {
		const result = checkOffer(
			{
				id: 3,
				gpu_name: "RTX 3060",
				gpu_ram: 12_288,
				cpu_ram: 65_536,
				num_gpus: 1,
				dph_total: 0.08,
				disk_space: 45,
				reliability: 0.995,
				rentable: true,
				storage_total_cost: 0.001,
				inet_down_cost_per_tb: 53,
				inet_up_cost_per_tb: 53,
			},
			VASTAI_GPU_PROFILES[0],
		);
		expect(result.eligible).toBe(false);
		expect(result.reasons).toContain("host verification is missing or unknown");
	});

	it.each([
		[{ verified: true }, "verified"],
		[{ verified: false }, "unverified"],
		[{ verification: "verified" }, "verified"],
		[{ verification: "unverified" }, "unverified"],
		[{ verification: "deverified" }, "deverified"],
		[{ is_vm_deverified: true }, "deverified"],
		[{ is_vm_deverified: false }, "unknown"],
		[{}, "unknown"],
		[{ verified: null, verification: null, is_vm_deverified: null }, "unknown"],
	] as const)("normalizes %j as %s", (fields, expected) => {
		expect(normalizeOfferVerification({ id: 100, ...fields }).state).toBe(
			expected,
		);
	});

	it("rejects conflicting verification fields", () => {
		const offer = { id: 101, verified: true, verification: "unverified" };
		expect(normalizeOfferVerification(offer).state).toBe("conflict");
		expect(
			checkOffer(
				{
					...offer,
					gpu_name: "RTX 3060",
					gpu_ram: 12,
					cpu_ram: 32,
					dph_total: 0.08,
					reliability: 0.99,
					rentable: true,
					storage_total_cost: 0.001,
					inet_down_cost_per_tb: 53,
					inet_up_cost_per_tb: 53,
				},
				VASTAI_GPU_PROFILES[0],
			).reasons,
		).toContain("host verification fields conflict");
	});

	it("accepts the documented verification status only when not deverified", () => {
		const base = {
			id: 102,
			gpu_name: "RTX 3060",
			gpu_ram: 12_288,
			cpu_ram: 65_536,
			num_gpus: 1,
			dph_total: 0.08,
			disk_space: 45,
			reliability: 0.995,
			rentable: true,
			storage_total_cost: 0.001,
			inet_down_cost_per_tb: 53,
			inet_up_cost_per_tb: 53,
			verification: "verified",
		};
		expect(
			checkOffer({ ...base, is_vm_deverified: false }, VASTAI_GPU_PROFILES[0])
				.eligible,
		).toBe(true);
		expect(
			checkOffer({ ...base, is_vm_deverified: true }, VASTAI_GPU_PROFILES[0])
				.reasons,
		).toContain("host verification fields conflict");
	});

	it("includes storage in a worst-case estimate when the offer exposes it", () => {
		const estimate = estimateOfferCost({
			id: 1,
			dph_total: 0.09,
			storage_total_cost: 0.01,
			inet_down_cost_per_tb: 53,
			inet_up_cost_per_tb: 53,
		});
		expect(estimate.maxTotalUsd).toBeCloseTo(1.31009, 4);
		expect(estimate.storagePricingKnown).toBe(true);
		expect(estimate.bandwidthPricingKnown).toBe(true);
		expect(estimate.modelDownloadGb).toBeCloseTo(12.4518, 4);
	});

	it("ranks total workload cost before raw GPU price", () => {
		const offers = [
			{
				id: 10,
				gpu_name: "RTX 3060",
				gpu_ram: 12_288,
				cpu_ram: 65_536,
				num_gpus: 1,
				dph_total: 0.08,
				storage_total_cost: 0.001,
				disk_space: 45,
				reliability: 0.995,
				verified: true,
				rentable: true,
				inet_down_cost_per_tb: 1,
				inet_up_cost_per_tb: 1,
			},
			{
				id: 11,
				gpu_name: "RTX 3060",
				gpu_ram: 12_288,
				cpu_ram: 65_536,
				num_gpus: 1,
				dph_total: 0.07,
				storage_total_cost: 0.001,
				disk_space: 45,
				reliability: 0.995,
				verified: true,
				rentable: true,
				inet_down_cost_per_tb: 100,
				inet_up_cost_per_tb: 100,
			},
		];
		expect(rankOffers(offers, VASTAI_GPU_PROFILES[0])[0]?.id).toBe(10);
	});

	it("stops a completed queue after five idle minutes", () => {
		const now = Date.now();
		expect(recoveryAction("running", 0, now - 5 * 60_000, now)).toBe(
			"stop-after-idle",
		);
	});

	it("only allows lifecycle mutations for OpenSlop-managed instances", () => {
		const managed = {
			id: 42,
			label: "openslop-flux2-klein-test",
			actual_status: "running",
		};
		const userOwned = {
			id: 43,
			label: "my-other-instance",
			actual_status: "running",
		};
		expect(isManagedInstance(managed, 42)).toBe(true);
		expect(isManagedInstance(userOwned, 43)).toBe(false);
		expect(findManagedInstance([userOwned, managed], 42)).toBe(managed);
		expect(findManagedInstance([userOwned], 43)).toBeNull();
	});
});
