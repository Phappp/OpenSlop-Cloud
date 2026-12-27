import { VastAiImage } from "@/lib/providers/image/vastai";
import type { ProviderType, Providers } from "@/lib/providers/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";

/** Vast.ai is intentionally image-only; audio, LLM and video keep their existing providers. */
export function vastAiProviderFor<K extends ProviderType>(
	type: K,
	model: string,
	scope?: CodexJobScope,
): Providers[K] {
	if (type !== "image")
		throw new Error(`Vast.ai does not provide ${type} models`);
	return new VastAiImage(model, scope) as unknown as Providers[K];
}
