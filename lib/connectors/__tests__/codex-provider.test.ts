import { describe, expect, it } from "vitest";
import { MODELS, modelEntry, modalitiesFor } from "../models";
import {
	isByokProvider,
	isLocalProvider,
	PROVIDER_CATALOG,
} from "../provider-catalog";
import { PROVIDERS } from "../types";

describe("Codex ImageGen provider", () => {
	it("is a local provider, not a BYOK provider", () => {
		expect(PROVIDERS).toContain("codex");
		expect(isLocalProvider("codex")).toBe(true);
		expect(isByokProvider("codex")).toBe(false);
	});

	it("advertises only its image model", () => {
		expect(MODELS.image.codex).toMatchObject({
			"Codex ImageGen": { id: "codex-imagegen" },
		});
		expect(modalitiesFor("codex")).toEqual(["image"]);
		expect(
			modelEntry("image", { provider: "codex", model: "Codex ImageGen" }),
		).toMatchObject({
			id: "codex-imagegen",
		});
	});

	it("describes CLI authentication instead of an API key", () => {
		expect(PROVIDER_CATALOG.codex).toMatchObject({
			name: "Codex",
			description: expect.stringContaining("Codex CLI"),
		});
	});
});
