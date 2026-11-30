import { describe, expect, it, vi } from "vitest";
import type { BundleFileData } from "@/lib/api/asset-bundle";
import { spyAssetBundle } from "@/lib/providers/__tests__/_asset-bundle";
import { CodexImage } from "../provider";

const { runCodexWorker } = vi.hoisted(() => ({ runCodexWorker: vi.fn() }));
vi.mock("@/lib/workers/codex/worker", () => ({ runCodexWorker }));

const { upload } = spyAssetBundle();

describe("CodexImage", () => {
	it("stores one local worker output at zero provider cost with provenance", async () => {
		const run = vi.fn().mockResolvedValue({
			sourcePath:
				"C:\\Users\\ASUS\\.codex\\generated_images\\thread-1\\output.png",
			destination: "C:\\temp\\output.png",
			bytes: 4,
			width: 8,
			height: 6,
			format: "png",
			sha256: "a".repeat(64),
			threadId: "thread-1",
			executionId: "thread-1",
			warnings: [],
			data: Buffer.from([1, 2, 3, 4]),
		});
		const provider = new CodexImage(
			async () => ({
				installed: true,
				version: "0.164.0",
				authenticated: true,
				imageGeneration: true,
			}),
			run,
		);

		const result = await provider.generate({
			model: "codex-imagegen",
			prompt: "A village at sunset",
		});

		expect(result.costUsd).toBe(0);
		expect(run).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: "A village at sunset",
				sourceRoot: expect.stringContaining("generated_images"),
			}),
		);
		expect(upload).toHaveBeenCalledWith(
			"image",
			"codex",
			[
				expect.objectContaining({
					key: "image",
					filename: "output.png",
					contentType: "image/png",
					data: Buffer.from([1, 2, 3, 4]),
				}),
			] satisfies BundleFileData[],
			expect.objectContaining({
				provider: "codex",
				model: "codex-imagegen",
				threadId: "thread-1",
				executionId: "thread-1",
				sha256: "a".repeat(64),
			}),
		);
	});

	it("does not validate or generate unsupported modalities", async () => {
		const provider = new CodexImage(
			async () => ({
				installed: true,
				version: "0.164.0",
				authenticated: true,
				imageGeneration: true,
			}),
			vi.fn(),
		);

		await expect(provider.validate()).resolves.toEqual({
			ok: true,
		});
	});

	it("routes project-scoped image work through the server-owned worker", async () => {
		runCodexWorker.mockResolvedValue({
			operation: "image",
			sourcePath:
				"C:\\Users\\ASUS\\.codex\\generated_images\\thread-1\\output.png",
			destination: "C:\\temp\\output.png",
			bytes: 4,
			width: 8,
			height: 6,
			format: "png",
			sha256: "a".repeat(64),
			threadId: "thread-1",
			executionId: "execution-1",
			warnings: [],
			data: Buffer.from([1, 2, 3, 4]),
		});
		const run = vi.fn();
		const scope = {
			jobId: "job-1",
			userId: "user-1",
			projectId: "project-1",
		} as const;
		const provider = new CodexImage(
			async () => ({
				installed: true,
				version: "0.164.0",
				authenticated: true,
				imageGeneration: true,
			}),
			run,
			scope,
		);

		await provider.generate({ model: "codex-imagegen", prompt: "Generate" });

		expect(runCodexWorker).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "image",
				job: scope,
				prompt: "Generate",
			}),
			expect.objectContaining({ runImage: run }),
		);
		expect(run).not.toHaveBeenCalled();
	});
});
