import { describe, expect, it } from "vitest";
import { codexProviderFor } from "../codex";

describe("codexProviderFor", () => {
	it("returns the Codex ImageGen provider for the supported image model", async () => {
		const provider = await codexProviderFor(
			"user-1",
			"image",
			"Codex ImageGen",
		);

		expect(provider.generate).toBeTypeOf("function");
		expect(provider.validate).toBeTypeOf("function");
	});

	it("fails closed for unsupported modalities and models", async () => {
		await expect(
			codexProviderFor("user-1", "video", "codex-imagegen"),
		).rejects.toThrow("Codex ImageGen only supports image.generate");
		await expect(
			codexProviderFor("user-1", "image", "other-model"),
		).rejects.toThrow("Codex ImageGen only supports image.generate");
	});
});
