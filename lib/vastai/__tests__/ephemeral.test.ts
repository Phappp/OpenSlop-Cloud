import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VastAiCli } from "../cli";
import { VASTAI_PINNED_TEMPLATE } from "../deployment-template";
import { DEFAULT_VASTAI_SETTINGS as settings } from "../settings";
import { selectOffer, destroyAndVerify } from "../worker-manager";

beforeEach(() => {
	vi.stubEnv("VASTAI_COMFYUI_IMAGE_DIGEST", VASTAI_PINNED_TEMPLATE.imageDigest);
	vi.stubEnv(
		"VASTAI_COMFYUI_WORKFLOW_JSON",
		"scripts/vastai/flux2_i2i_api.json",
	);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

it("selects only verified affordable Ephemeral offers with matching smoke evidence", async () => {
	const cli = new VastAiCli();
	const valid = {
		id: 1,
		gpu_name: "RTX 3060",
		gpu_ram: 12288,
		cpu_ram: 64000,
		num_gpus: 1,
		disk_space: 200,
		reliability: 0.999,
		dph_total: 0.08,
		storage_total_cost: 0.01,
		verification: "verified",
		inet_up_cost: 0.001,
		inet_down_cost: 0.001,
	};
	vi.spyOn(cli, "searchOffers").mockResolvedValue([
		{ ...valid, id: 2, verified: false },
		{ ...valid, id: 3, inet_up_cost: undefined },
		valid,
	]);
	vi.spyOn(cli, "showUser").mockResolvedValue({ balance: 1 });
	const choose = (budgetUsd = 0.5) =>
		selectOffer(cli, { ...settings, budgetUsd }, 8, { mode: "production" });
	expect((await choose()).offer.id).toBe(1);
	await expect(choose(0.01)).rejects.toThrow(/budget/);
	vi.stubEnv("VASTAI_COMFYUI_IMAGE_DIGEST", "wrong");
	await expect(choose()).rejects.toThrow(/timings/);
});

it("uses the same pinned smoke evidence when lifecycle mode is Smart Auto", async () => {
	const cli = new VastAiCli();
	const offer = {
		id: 11,
		gpu_name: "RTX 3060",
		gpu_ram: 12288,
		cpu_ram: 64000,
		num_gpus: 1,
		disk_space: 200,
		reliability: 0.999,
		dph_total: 0.08,
		storage_total_cost: 0.01,
		verification: "verified",
		is_vm_deverified: false,
		inet_up_cost: 0.001,
		inet_down_cost: 0.001,
	};
	vi.spyOn(cli, "searchOffers").mockResolvedValue([offer]);
	vi.spyOn(cli, "showUser").mockResolvedValue({ balance: 1 });
	const result = await selectOffer(
		cli,
		{ ...settings, operationMode: "smart-auto" },
		8,
		{ mode: "production" },
	);
	expect(result.offer.id).toBe(11);
});

it("retries a transient destroy failure only for the original worker", async () => {
	vi.useFakeTimers();
	const cli = new VastAiCli();
	const destroy = vi
		.spyOn(cli, "destroyInstance")
		.mockRejectedValueOnce(new Error("timeout"))
		.mockResolvedValue({});
	const done = destroyAndVerify(cli, 123);
	await vi.runAllTimersAsync();
	await done;
	expect(destroy.mock.calls).toEqual([[123], [123]]);
});
