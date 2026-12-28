import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OmniVoiceTTS } from "@/lib/providers/tts/omnivoice";

class ExposedOmniVoiceTTS extends OmniVoiceTTS {
	generateRaw(params: never) {
		return this._generate(params);
	}
}

describe("OmniVoice emotion conditioning", () => {
	let temporaryDirectory: string | undefined;

	afterEach(async () => {
		vi.unstubAllEnvs();
		if (temporaryDirectory)
			await rm(temporaryDirectory, { recursive: true, force: true });
		temporaryDirectory = undefined;
	});

	it("forwards whole-line emotion style separately from inline cues", async () => {
		temporaryDirectory = await fsTempDirectory();
		const profileDirectory = path.join(
			temporaryDirectory,
			"vietnamese-narrator-clone",
		);
		await mkdir(profileDirectory, { recursive: true });
		await writeFile(
			path.join(profileDirectory, "voice_clone_prompt.pt"),
			"test",
		);
		vi.stubEnv("OPENSLOP_OMNIVOICE_VOICE_CLONE_DIR", temporaryDirectory);

		let captured: Record<string, unknown> | undefined;
		const provider = new ExposedOmniVoiceTTS(
			async () => ({
				enabled: true,
				ready: true,
				installed: true,
				torchInstalled: true,
				device: "cpu",
				model: "k2-fsa/OmniVoice",
			}),
			(async (options: Record<string, unknown>) => {
				captured = options;
				return {
					data: Buffer.from("wav"),
					bytes: 3,
					sha256: "0".repeat(64),
					durationSeconds: 1,
					segmentSeconds: options.segments ? [0.2, 0.5, 0.3] : undefined,
					sampleRate: 24_000,
					channels: 1,
					frameCount: 24_000,
					warnings: [],
				};
			}) as never,
			{ jobId: "job", userId: "user", projectId: "project" },
		);

		await provider.generateRaw({
			model: "omnivoice-pytorch",
			prompt: "Bạn [sigh] nhìn ra ngoài.",
			voiceId: "vietnamese-narrator-clone",
			projectId: "project",
			emotion: "excited",
		} as never);

		expect(captured?.text).toBe("Bạn [sigh] nhìn ra ngoài.");
		expect(captured?.instruct).toBe("high pitch");
		const result = await provider.generateRaw({
			model: "omnivoice-pytorch",
			prompt: "Bạn [tone=sad]chờ[/tone] tôi.",
			voiceId: "vietnamese-narrator-clone",
			projectId: "project",
			emotion: "excited",
		} as never);
		expect(captured?.instruct).toBeUndefined();
		expect(captured?.text).toBe("Bạn chờ tôi.");
		expect(captured?.segments).toEqual([
			{ text: "Bạn" },
			{ text: "chờ", instruct: "low pitch" },
			{ text: "tôi." },
		]);
		expect(result.textTimestamps?.map((c) => c.startMs)).toEqual([0, 200, 700]);
	});
});

async function fsTempDirectory(): Promise<string> {
	return await import("node:fs/promises").then(({ mkdtemp }) =>
		mkdtemp(path.join(os.tmpdir(), "openslop-omnivoice-test-")),
	);
}
