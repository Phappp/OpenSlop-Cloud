import type { ProviderType, Providers } from "@/lib/providers/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";

const CODEX_IMAGE_MODEL = "Codex ImageGen";

export async function codexProviderFor<K extends ProviderType>(
	_userId: string,
	type: K,
	model: string,
	scope?: CodexJobScope,
): Promise<Providers[K]> {
	if (type !== "image" || model !== CODEX_IMAGE_MODEL) {
		throw new Error("Codex ImageGen only supports image.generate");
	}
	const { CodexImage } = await import("@/lib/workers/codex-imagegen/provider");
	return new CodexImage(undefined, undefined, scope) as unknown as Providers[K];
}
