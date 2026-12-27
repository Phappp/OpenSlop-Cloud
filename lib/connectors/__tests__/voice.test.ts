import { describe, expect, it } from "vitest";
import { HttpVoiceConnector } from "../voice/connector";
import { mockGatewaySequence } from "./_gateway-mock";

const connector = () =>
	new HttpVoiceConnector({
		projectId: "project-1",
		model: { provider: "omnivoice", model: "OmniVoice PyTorch" },
	});

describe("HttpVoiceConnector", () => {
	it.each([
		undefined,
		"auto-vi",
		"design-vi-calm",
		"v-picked",
		"foreign-narrator-clone",
	])("refuses %s without searching", async (pickedVoiceId) => {
		const fetch = mockGatewaySequence([]);
		await expect(
			connector().generate({ prompt: "", language: "vi", pickedVoiceId }),
		).rejects.toThrow(/clone/);
		expect(fetch).not.toHaveBeenCalled();
	});
	it("retains the exact clone across retries", async () => {
		const pickedVoiceId = "vietnamese-narrator-clone";
		for (let i = 0; i < 2; i++)
			await expect(
				connector().generate({ prompt: "", language: "vi", pickedVoiceId }),
			).resolves.toMatchObject({ voiceId: pickedVoiceId });
	});
});
