import { PROVIDERS, type Provider } from "./types";

/**
 * A brand mark. Marks drawn in one flat color are `masked`, so the icon paints
 * in the current text color and stays legible in both themes; marks that carry
 * their own plate or palette are drawn as-is.
 */
export type BrandMark = { src: string; masked: boolean };

export type ProviderMeta = {
	name: string;
	description: string;
	mark: BrandMark;
};

export type BYOKProviderMeta = ProviderMeta & { keysUrl: string };

/**
 * Every provider a generation can be routed through. `openslop` is the hosted
 * one and needs no key; the rest are the user's own, reached with the key they
 * store on their account.
 */
export const PROVIDER_CATALOG: Record<typeof MANAGED_PROVIDER, ProviderMeta> &
	Record<LocalProvider, ProviderMeta> &
	Record<BYOKProvider, BYOKProviderMeta> = {
	openslop: {
		name: "OpenSlop",
		description: "Hosted models, included with your account. No key needed.",
		mark: { src: "/openslop-mark.svg", masked: true },
	},
	codex: {
		name: "Codex",
		description: "Local image generation through your authenticated Codex CLI.",
		mark: { src: "/icons/openai.svg", masked: false },
	},
	anthropic: {
		name: "Anthropic",
		description: "Claude models for scripting, editing and Sloppy's reasoning.",
		mark: { src: "/icons/claude.svg", masked: false },
		keysUrl: "https://console.anthropic.com/settings/keys",
	},
	runware: {
		name: "Runware",
		description: "Image and video generation across many open model families.",
		mark: { src: "/icons/runware.svg", masked: false },
		keysUrl: "https://my.runware.ai/keys",
	},
	cartesia: {
		name: "Cartesia",
		description: "Low-latency speech with a large searchable voice library.",
		mark: { src: "/icons/cartesia.svg", masked: true },
		keysUrl: "https://play.cartesia.ai/keys",
	},
	moss: {
		name: "MOSS TTS",
		description:
			"Opt-in local CPU speech from a pinned MOSS-TTS-Nano ONNX install; no automatic downloads.",
		mark: { src: "/openslop-mark.svg", masked: true },
	},
	elevenlabs: {
		name: "ElevenLabs",
		description: "Sound effects and music generation from a text prompt.",
		mark: { src: "/icons/elevenlabs.svg", masked: false },
		keysUrl: "https://elevenlabs.io/app/settings/api-keys",
	},
};

export const MANAGED_PROVIDER = "openslop" as const;

export const LOCAL_PROVIDERS = ["codex", "moss"] as const;

export type LocalProvider = (typeof LOCAL_PROVIDERS)[number];

export type BYOKProvider = Exclude<
	Provider,
	typeof MANAGED_PROVIDER | LocalProvider
>;

export const isProvider = (value: string | undefined): value is Provider =>
	PROVIDERS.some((provider) => provider === value);

export const isLocalProvider = (
	provider: Provider,
): provider is LocalProvider =>
	LOCAL_PROVIDERS.some((local) => local === provider);

export const isByokProvider = (provider: Provider): provider is BYOKProvider =>
	provider !== MANAGED_PROVIDER && !isLocalProvider(provider);

export const BYOK_PROVIDERS = PROVIDERS.filter(isByokProvider);
