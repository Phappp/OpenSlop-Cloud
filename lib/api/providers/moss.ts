import type { ProviderType, Providers } from "@/lib/providers/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";

const MOSS_TTS_MODEL = "MOSS TTS Nano";

export async function mossProviderFor<K extends ProviderType>(
	_userId: string,
	type: K,
	model: string,
	scope?: CodexJobScope,
): Promise<Providers[K]> {
	if (type !== "tts" || model !== MOSS_TTS_MODEL)
		throw new Error("MOSS TTS only supports tts.generate");
	const { MossTTS } = await import("@/lib/providers/tts/moss");
	return new MossTTS(undefined, undefined, scope) as unknown as Providers[K];
}
