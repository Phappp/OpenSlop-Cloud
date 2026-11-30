import { describe, expect, it } from "vitest";
import { mossProviderFor } from "../moss";

describe("mossProviderFor", () => {
	it("returns the local MOSS TTS provider", async () => {
		const provider = await mossProviderFor("user-1", "tts", "MOSS TTS Nano");
		expect(provider.generate).toBeTypeOf("function");
		expect(provider.validate).toBeTypeOf("function");
	});

	it("fails closed for unsupported modalities and models", async () => {
		await expect(
			mossProviderFor("user-1", "image", "MOSS TTS Nano"),
		).rejects.toThrow("MOSS TTS only supports tts.generate");
		await expect(
			mossProviderFor("user-1", "tts", "other-model"),
		).rejects.toThrow("MOSS TTS only supports tts.generate");
	});
});
