import type { ProviderType, Providers } from "@/lib/providers/types";

const EZMAKER_IMAGE_MODEL = "EzMaker Image-to-Image (UI)";

export async function ezmakerProviderFor<K extends ProviderType>(
	type: K,
	model: string,
): Promise<Providers[K]> {
	if (type !== "image" || model !== EZMAKER_IMAGE_MODEL) {
		throw new Error("EzMaker UI only supports image.generate");
	}
	const { EzMakerImage } = await import("@/lib/providers/image/ezmaker-ui");
	return new EzMakerImage() as unknown as Providers[K];
}
