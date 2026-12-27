import { expect, it } from "vitest";
import { ClaudeLocal, account } from "../llm/claude-local";
import { apiPrefixFor } from "@/lib/gateway/prefix";
import { localModel, byokModel } from "@/lib/api/generation-schema";

it("keeps Claude Code separate from Anthropic API keys", () => {
	const pick = {
		provider: "claude-local",
		model: "Claude Code Local · Sonnet",
	};
	expect(localModel("llm").parse(pick)).toEqual(pick);
	expect(byokModel("llm").safeParse(pick).success).toBe(false);
	expect(apiPrefixFor("claude-local")).toBe("/api/claude-local");
	expect(apiPrefixFor("anthropic")).toBe("/api/third-party");
});
it("rejects arbitrary CLI model flags", async () => {
	await expect(
		new ClaudeLocal().generate({ prompt: "test", model: "--help" }),
	).rejects.toThrow("Unknown Claude Code model");
});
it.skipIf(process.env.RUN_LOCAL_CLAUDE_TEST !== "1")(
	"streams a reply using the signed-in account",
	async () => {
		expect((await account()).connected).toBe(true);
		let answer = "";
		for await (const chunk of new ClaudeLocal().stream({
			model: "sonnet",
			prompt:
				"Reply with just the English name of the color of the raincoat in this image.",
			referenceImages: ["http://localhost:3000/last-signal/1.png"],
		}))
			answer += chunk.text;
		expect(answer.toLowerCase()).toContain("yellow");
	},
	60000,
);
