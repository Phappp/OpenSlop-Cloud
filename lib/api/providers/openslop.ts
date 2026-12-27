import once from "lodash/once";
import { OPENSLOP_IMAGE_MODELS } from "@/lib/connectors/image/openslop/models";
import { OPENSLOP_LLM_MODELS } from "@/lib/connectors/llm/openslop/models";
import { OPENSLOP_MUSIC_MODELS } from "@/lib/connectors/music/openslop/models";
import { OPENSLOP_SFX_MODELS } from "@/lib/connectors/sfx/openslop/models";
import { OPENSLOP_STT_MODELS } from "@/lib/connectors/stt/openslop/models";
import { OPENSLOP_TTS_MODELS } from "@/lib/connectors/tts/openslop/models";
import { OPENSLOP_VIDEO_MODELS } from "@/lib/connectors/video/openslop/models";
import { RunwareImage } from "@/lib/providers/image/runware";
import { AnthropicLLM } from "@/lib/providers/llm/anthropic";
import { ElevenLabsMusic } from "@/lib/providers/music/elevenlabs";
import { ElevenLabsSFX } from "@/lib/providers/sfx/elevenlabs";
import { ElevenLabsSTT } from "@/lib/providers/stt/elevenlabs";
import { CartesiaTTS } from "@/lib/providers/tts/cartesia";
import type { ProviderType, Providers } from "@/lib/providers/types";
import { RunwareVideo } from "@/lib/providers/video/runware";

const hosted = <R>(
	envVar: string,
	Real: new (apiKey: string) => R,
): (() => R) =>
	once(() => {
		const apiKey = process.env[envVar];
		if (!apiKey?.trim()) {
			throw new Error(
				`This real provider requires ${envVar}. Mock media providers are disabled; configure the key before generating.`,
			);
		}
		return new Real(apiKey);
	});

type Sources<K extends ProviderType, TModels> = Record<
	keyof TModels,
	() => Providers[K]
>;

/** Keyed by the model tables' own names, so a model cannot be listed without saying what serves it. */
const OPENSLOP_PROVIDERS: {
	llm: Sources<"llm", typeof OPENSLOP_LLM_MODELS>;
	tts: Sources<"tts", typeof OPENSLOP_TTS_MODELS>;
	image: Sources<"image", typeof OPENSLOP_IMAGE_MODELS>;
	video: Sources<"video", typeof OPENSLOP_VIDEO_MODELS>;
	sfx: Sources<"sfx", typeof OPENSLOP_SFX_MODELS>;
	music: Sources<"music", typeof OPENSLOP_MUSIC_MODELS>;
	stt: Sources<"stt", typeof OPENSLOP_STT_MODELS>;
} = {
	llm: {
		"Claude Opus 5.5": hosted("ANTHROPIC_API_KEY", AnthropicLLM),
		"Claude Opus 5": hosted("ANTHROPIC_API_KEY", AnthropicLLM),
	},
	tts: { "Sonic 3.6": hosted("CARTESIA_API_KEY", CartesiaTTS) },
	image: {
		"Muse Image": hosted("RUNWARE_API_KEY", RunwareImage),
		"Seedream 5 Lite": hosted("RUNWARE_API_KEY", RunwareImage),
		"Grok Imagine 2.0": hosted("RUNWARE_API_KEY", RunwareImage),
		"GPT Image 2.6 Sunburst": hosted("RUNWARE_API_KEY", RunwareImage),
	},
	video: {
		"Kling 3 Omni": hosted("RUNWARE_API_KEY", RunwareVideo),
		"Kling 4 Omni": hosted("RUNWARE_API_KEY", RunwareVideo),
		"Seedance 2 Fast": hosted("RUNWARE_API_KEY", RunwareVideo),
	},
	sfx: {
		"Eleven Text to Sound v2": hosted("ELEVENLABS_API_KEY", ElevenLabsSFX),
	},
	music: {
		"Eleven Music v1": hosted("ELEVENLABS_API_KEY", ElevenLabsMusic),
	},
	stt: {
		"Scribe v2": hosted("ELEVENLABS_API_KEY", ElevenLabsSTT),
	},
};

export function hostedProviderFor<K extends ProviderType>(
	type: K,
	model: string,
): Providers[K] {
	const sources: Partial<Record<string, () => Providers[ProviderType]>> =
		OPENSLOP_PROVIDERS[type];
	const source = sources[model];
	if (!source) throw new Error(`OpenSlop hosts no ${type} model "${model}"`);
	return source() as Providers[K];
}
