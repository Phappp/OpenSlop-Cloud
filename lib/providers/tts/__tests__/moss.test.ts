import { describe, expect, it, vi } from "vitest";
import { spyAssetBundle } from "@/lib/providers/__tests__/_asset-bundle";

const { runMossTts, readMossStatus } = vi.hoisted(() => ({
	runMossTts: vi.fn(),
	readMossStatus: vi.fn(),
}));

vi.mock("@/lib/workers/moss-tts/runner", () => ({ runMossTts }));
vi.mock("@/lib/workers/moss-tts/model", () => ({ readMossStatus }));

import { MossTTS } from "../moss";

const scope = { jobId: "job-1", userId: "user-1", projectId: "project-1" };

describe("MossTTS", () => {
	const { upload } = spyAssetBundle();

	it("is disabled by default", async () => {
		readMossStatus.mockResolvedValue({
			enabled: false,
			ready: false,
			error: "MOSS TTS is disabled by default",
		});

		await expect(new MossTTS().validate()).resolves.toEqual({
			ok: false,
			error: "MOSS TTS is disabled by default",
		});
	});

	it("runs a ready built-in voice and stores audio plus empty timestamps", async () => {
		readMossStatus.mockResolvedValue({
			enabled: true,
			ready: true,
			modelDir: "C:/models",
			sourceDir: "C:/source",
		});
		runMossTts.mockResolvedValue({
			data: Buffer.from([1, 2, 3, 4]),
			bytes: 4,
			sha256: "b".repeat(64),
			durationSeconds: 1,
			sampleRate: 48000,
			channels: 2,
			frameCount: 30,
			generationHitFrameLimit: false,
			eosDetected: true,
			textChunks: ["Hello"],
			preparedTexts: ["Hello"],
			warnings: [],
		});
		const result = await new MossTTS(undefined, undefined, scope).generate({
			prompt: "Hello",
			voiceId: "Ava",
			model: "moss-tts-nano",
		});

		expect(result.costUsd).toBe(0);
		expect(result.output.provider).toBe("moss");
		expect(runMossTts).toHaveBeenCalledWith(
			expect.objectContaining({
				text: "Hello",
				voice: "Ava",
				modelDir: "C:/models",
				sourceDir: "C:/source",
			}),
		);
		const files = upload.mock.calls[0]?.[2] ?? [];
		expect(files.map((file) => file.key)).toEqual(["audio", "timestamps"]);
		expect(result.output.metadata).toMatchObject({
			provider: "moss",
			model: "moss-tts-nano",
			voiceId: "Ava",
			eosDetected: true,
		});
	});

	it("rejects an unknown built-in voice before starting Python", async () => {
		readMossStatus.mockResolvedValue({
			enabled: true,
			ready: true,
			modelDir: "C:/models",
			sourceDir: "C:/source",
		});

		await expect(
			new MossTTS(undefined, undefined, scope).generate({
				prompt: "Hello",
				voiceId: "unknown",
				model: "moss-tts-nano",
			}),
		).rejects.toThrow("MOSS built-in voice");
		expect(runMossTts).not.toHaveBeenCalled();
	});
});
