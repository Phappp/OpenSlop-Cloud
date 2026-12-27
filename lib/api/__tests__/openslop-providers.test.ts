import { describe, expect, it, vi } from "vitest";

const classes = vi.hoisted(() => ({
	RunwareImage: vi.fn(),
	RunwareVideo: vi.fn(),
	ElevenLabsMusic: vi.fn(),
	ElevenLabsSFX: vi.fn(),
	AnthropicLLM: vi.fn(),
	CartesiaTTS: vi.fn(),
}));

vi.mock("@/lib/providers/image/runware", () => ({
	RunwareImage: classes.RunwareImage,
}));
vi.mock("@/lib/providers/video/runware", () => ({
	RunwareVideo: classes.RunwareVideo,
}));
vi.mock("@/lib/providers/music/elevenlabs", () => ({
	ElevenLabsMusic: classes.ElevenLabsMusic,
}));
vi.mock("@/lib/providers/sfx/elevenlabs", () => ({
	ElevenLabsSFX: classes.ElevenLabsSFX,
}));
vi.mock("@/lib/providers/llm/anthropic", () => ({
	AnthropicLLM: classes.AnthropicLLM,
}));
vi.mock("@/lib/providers/tts/cartesia", () => ({
	CartesiaTTS: classes.CartesiaTTS,
}));

/** The hosted table caches each provider for the life of its module, so every case loads a fresh one. */
async function loadHostedProviderFor() {
	vi.resetModules();
	return (await import("../providers/openslop")).hostedProviderFor;
}

const HOSTED = [
	{
		type: "image",
		model: "Muse Image",
		envVar: "RUNWARE_API_KEY",
		real: "RunwareImage",
	},
	{
		type: "video",
		model: "Kling 3 Omni",
		envVar: "RUNWARE_API_KEY",
		real: "RunwareVideo",
	},
	{
		type: "music",
		model: "Eleven Music v1",
		envVar: "ELEVENLABS_API_KEY",
		real: "ElevenLabsMusic",
	},
	{
		type: "sfx",
		model: "Eleven Text to Sound v2",
		envVar: "ELEVENLABS_API_KEY",
		real: "ElevenLabsSFX",
	},
	{
		type: "llm",
		model: "Claude Opus 5",
		envVar: "ANTHROPIC_API_KEY",
		real: "AnthropicLLM",
	},
	{
		type: "tts",
		model: "Sonic 3.6",
		envVar: "CARTESIA_API_KEY",
		real: "CartesiaTTS",
	},
] as const;

describe("hostedProviderFor", () => {
	describe.each(HOSTED)("$type $model", ({ type, model, envVar, real }) => {
		it(`builds ${real} with ${envVar}`, async () => {
			vi.stubEnv(envVar, "secret");
			const hostedProviderFor = await loadHostedProviderFor();

			expect(hostedProviderFor(type, model)).toBeInstanceOf(classes[real]);
			expect(classes[real]).toHaveBeenCalledWith("secret");
		}, 60_000);

		it(`fails clearly without ${envVar}`, async () => {
			vi.stubEnv(envVar, undefined);
			const hostedProviderFor = await loadHostedProviderFor();

			expect(() => hostedProviderFor(type, model)).toThrow(
				`This real provider requires ${envVar}`,
			);
			expect(classes[real]).not.toHaveBeenCalled();
		});
	});

	it("builds each hosted model once", async () => {
		vi.stubEnv("CARTESIA_API_KEY", "secret");
		const hostedProviderFor = await loadHostedProviderFor();

		expect(hostedProviderFor("tts", "Sonic 3.6")).toBe(
			hostedProviderFor("tts", "Sonic 3.6"),
		);
	});

	it("throws for a model OpenSlop does not host", async () => {
		const hostedProviderFor = await loadHostedProviderFor();

		expect(() => hostedProviderFor("video", "Seedance 2.5")).toThrow(
			'OpenSlop hosts no video model "Seedance 2.5"',
		);
	});
});
