import type { ProviderType, Providers } from "@/lib/providers/types";

const CODEX_IMAGE_MODEL = "Codex ImageGen";

export async function codexProviderFor<K extends ProviderType>(
	_userId: string,
	type: K,
	model: string,
): Promise<Providers[K]> {
	if (type !== "image" || model !== CODEX_IMAGE_MODEL) {
		throw new Error("Codex ImageGen only supports image.generate");
	}
	const { CodexImage } = await import("@/lib/workers/codex-imagegen/provider");
	return new CodexImage() as unknown as Providers[K];
}
