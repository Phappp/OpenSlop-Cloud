import { sceneReferences } from "@/lib/vastai/scene-references";
import { referenceUrls } from "@/lib/canvas/assets";
import {
	parseReferenceImages,
	REFERENCE_IMAGES_ATTR,
	serializeReferenceImages,
} from "@/lib/connectors/attributes/reference-images";
import type { ConnectorPlugin } from "@/lib/connectors/types";
import type { Read } from "@/lib/generation/declare";

export type ParamsWithReferenceImages = {
	prompt: string;
	referenceImages?: string[];
	[REFERENCE_IMAGES_ATTR]?: string;
};

const PROJECT_REFERENCES = "the reference images";

/**
 * Project assets can be stored as same-origin paths (for example
 * `/reference-library/...`). Remote providers receive the request from the
 * server, so a relative path is not a usable image URL there. Resolve those
 * paths at the browser boundary while preserving data and remote URLs.
 */
function resolveReferenceUrl(value: string): string {
	if (!value.startsWith("/") || typeof window === "undefined") return value;
	return new URL(value, window.location.origin).href;
}

/** Read only while inherited, so an override neither reads nor stales on the project's. */
const inheritedReferences: Read = (
	{ generationAttributes: attrs = {} },
	{ canvas },
) => ({
	[PROJECT_REFERENCES]:
		attrs[REFERENCE_IMAGES_ATTR] === undefined
			? serializeReferenceImages(referenceUrls(canvas))
			: undefined,
});

export function createReferenceImagesPlugin(
	standaloneAsset = false,
): ConnectorPlugin<ParamsWithReferenceImages> {
	return {
		name: "reference-images",
		reads: [inheritedReferences],
		beforeGenerate(params, ctx) {
			const { [REFERENCE_IMAGES_ATTR]: override, ...rest } = params;
			// Standalone prop/character sheets should not inherit the story's entire background library.
			if (
				override === undefined &&
				(params as { provider?: string }).provider === "codex" &&
				standaloneAsset
			)
				return { ...rest, referenceImages: [] };
			const referenceImages = (
				parseReferenceImages(override ?? ctx.reads?.[PROJECT_REFERENCES]) ?? []
			).map(resolveReferenceUrl);
			if ((params as { provider?: string }).provider === "vastai") {
				const selected = sceneReferences({ ...rest, referenceImages });
				if (override) {
					const omitted = referenceImages.filter(
						(url) => !selected.urls.includes(url),
					);
					const additional = omitted.filter(
						(url) =>
							!(
								url.endsWith("/watchtower-exterior.png") &&
								selected.urls.some((chosen) =>
									chosen.endsWith("/watchtower-exterior.png"),
								)
							),
					);
					if (additional.length) {
						throw new Error(
							"Ảnh đã chọn vượt giới hạn hoặc không khớp cảnh. Chọn tối đa ba ảnh hoặc tách cảnh.",
						);
					}
				}
				if (override === undefined && !selected.urls.length)
					return { ...rest, referenceImages: [] };
			}
			return { ...rest, referenceImages };
		},
	};
}
