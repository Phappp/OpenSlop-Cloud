import { describe, expect, it } from "vitest";
import { parseCodexStatus } from "../status";

describe("parseCodexStatus", () => {
	it("reports only safe capability state from CLI output", () => {
		expect(
			parseCodexStatus({
				version: "codex-cli 0.164.0",
				login: "Logged in using ChatGPT",
				features: "image_generation stable true",
			}),
		).toEqual({
			installed: true,
			version: "0.164.0",
			authenticated: true,
			imageGeneration: true,
		});
	});

	it("does not expose credentials when the CLI is unavailable", () => {
		expect(
			parseCodexStatus({
				version: "",
				login: "Not logged in",
				features: "",
				error: "codex command failed with token=secret",
			}),
		).toEqual({
			installed: false,
			version: null,
			authenticated: false,
			imageGeneration: false,
			error: "codex command failed",
		});
	});
});
