import type { ProviderType, Providers } from "@/lib/providers/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";

const OMNIVOICE_TTS_MODEL = "OmniVoice PyTorch";

export async function omnivoiceProviderFor<K extends ProviderType>(
	_userId: string,
	type: K,
	model: string,
	scope?: CodexJobScope,
): Promise<Providers[K]> {
	if (type !== "tts" || model !== OMNIVOICE_TTS_MODEL)
		throw new Error("OmniVoice only supports tts.generate");
	const { OmniVoiceTTS } = await import("@/lib/providers/tts/omnivoice");
	return new OmniVoiceTTS(
		undefined,
		undefined,
		scope,
	) as unknown as Providers[K];
}
