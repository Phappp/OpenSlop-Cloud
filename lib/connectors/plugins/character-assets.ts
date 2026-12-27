import pickBy from "lodash/pickBy";
import { findImageAsset, getAssets, referenceUrls } from "@/lib/canvas/assets";
import escapeRegExp from "lodash/escapeRegExp";
import { isGenerated, type CanvasElement } from "@/lib/canvas/types";
import { referencedNames } from "@/lib/connectors/name-refs";
import { noxAvatarForShot } from "@/lib/connectors/nox-view";
import { isPictured, isVoiced } from "@/lib/connectors/characters";
import type {
	AssetResult,
	Character,
	ConnectorPlugin,
	PluginContext,
} from "@/lib/connectors/types";
import { foundVoice, speakerVoices } from "@/lib/connectors/voice/voices";
import type { Dependency } from "@/lib/generation/declare";
import { getPromptText } from "@/lib/generation/inputs";

export type ParamsWithCharacters = {
	prompt: string;
	noxView?: string;
	characterAssets?: Character[];
};

// Older storyboards expanded asset descriptions into prose before saving.
// Recover links before dependency discovery and again during generation.
export function linkedShot(text: string) {
	if (!/\bShot \d+ of a continuous Vietnamese survival story\./i.test(text))
		return text;
	let shot = text
		.replace(/\bNox:/g, "{{Protagonist}}:")
		.replace(/\bWatchtower:/g, "{{Watchtower}}:");
	// Preserve offsets when masking boilerplate so repeated prop words resolve at the visible occurrence.
	const visible = shot.replace(
		/No hat[^.]*\.|narrow wooden ladder, crossed support beams/gi,
		(s) => " ".repeat(s.length),
	);
	const candidates = Array.from(
		visible.matchAll(
			/\b(rice sack|sack of rice|lantern|radio|wooden ladder)\b/gi,
		),
	);
	// An incidental ladder belongs to the tower. Reserve the last slot for a foreground prop.
	for (const match of candidates.sort(
		(a, b) => Number(/ladder/i.test(a[0])) - Number(/ladder/i.test(b[0])),
	)) {
		const clause =
			visible
				.slice(0, match.index)
				.split(/[.!?;]/)
				.pop() ?? "";
		if (
			/\b(no|without|absent|never|missing)\b/i.test(clause) ||
			clause.endsWith("{{")
		)
			continue;
		const name = /rice/i.test(match[0])
			? "Rice Sack"
			: /ladder/i.test(match[0])
				? "Wooden Ladder"
				: /radio/i.test(match[0])
					? "Radio"
					: "Lantern";
		if (referencedNames(shot).length >= 3) break;
		shot =
			shot.slice(0, match.index) +
			"{{" +
			name +
			"}}" +
			shot.slice(match.index + match[0].length);
		break;
	}
	return shot
		.replace(
			/(\{\{Protagonist\}\}): round ivory face,[^.]+\. No hat[^.]*\./g,
			"$1",
		)
		.replace(
			/(\{\{Watchtower\}\}): an abandoned wooden watchtower[^.]*\. It must remain wood, never concrete\./g,
			"$1 (weathered timber posts, crossed beams and plank cabin)",
		)
		.replace(
			/(no character\.[\s\S]*?)\bthe full wooden structure, ladder and distant valley are readable\./i,
			(s) =>
				/close detail/i.test(text)
					? s.replace(
							/the full wooden structure[^.]+\./i,
							"Frame the worn ladder rungs and frost on the wood.",
						)
					: s,
		)
		.replace(
			/Wide dawn establishing shot, no character\./i,
			/close detail/i.test(text)
				? "Dawn detail, no character."
				: "Wide dawn establishing shot, no character.",
		);
}

const referencedImageNames = (element: CanvasElement): string[] =>
	referencedNames(
		element.type === "image"
			? linkedShot(getPromptText(element))
			: getPromptText(element),
	);

const imageLabel = (name: string) => `${name}'s image`;

// Older Watchtower scripts sometimes describe a placed prop in plain text.
// Only infer an exact multi-word project prop with a visible support cue.
const placedProp: Dependency = (element, { canvas }) => {
	if (
		element.type !== "image" ||
		!referenceUrls(canvas).some((url) => url.includes("/watchtower-365-days/"))
	)
		return {};
	const names = referencedImageNames(element);
	if (
		names.length >= 3 ||
		!names.includes("Protagonist") ||
		!names.includes("Watchtower")
	)
		return {};
	const text = getPromptText(element);
	for (const prop of getAssets(canvas)) {
		if (prop.type !== "asset_prop" || !isGenerated(prop)) continue;
		const name = prop.generationAttributes?.name;
		if (!name || !name.includes(" ") || names.includes(name)) continue;
		const match = new RegExp(
			"\\b" + escapeRegExp(name) + "\\s+(?:sits|rests|stands|lies)\\b",
			"i",
		).exec(text);
		if (
			match &&
			!/\b(no|without|missing|absent|not)\b/i.test(
				text.slice(0, match.index).split(/[.!?]/).pop() ?? "",
			)
		)
			return { ["placed prop: " + name]: prop };
	}
	return {};
};

/** Same-origin character sheets must be absolute before a server-side provider fetches them. */
function resolveAssetUrl(value: string): string {
	if (!value.startsWith("/") || typeof window === "undefined") return value;
	return new URL(value, window.location.origin).href;
}

const shownImages: Dependency = (element, { canvas }) =>
	Object.fromEntries(
		referencedImageNames(element).map((name) => [
			imageLabel(name),
			findImageAsset(canvas, name),
		]),
	);

const characterOf = (
	ctx: PluginContext,
	name: string,
	shot?: string,
	view?: string,
): Character => {
	const voice = foundVoice(ctx, name);
	const source = ctx.dependencies?.[imageLabel(name)]?.imageUrl;
	const imageUrl =
		source && shot && /^(Protagonist|Nox)$/i.test(name)
			? noxAvatarForShot(source, shot, view)
			: source;
	return {
		name,
		...(ctx.reads?.["asset id: " + name]
			? {
					assetId: ctx.reads["asset id: " + name],
					role: ctx.reads["asset role: " + name] as Character["role"],
				}
			: {}),
		...pickBy({
			avatarUrl: imageUrl ? resolveAssetUrl(imageUrl) : undefined,
			voice: voice?.audioUrl
				? { url: voice.audioUrl, durationSec: voice.durationSec }
				: undefined,
		}),
	};
};

/** Assets arrive as dependency results, so this never races the jobs making them. */
export function createCharacterAssetsPlugin({
	voices,
}: {
	voices: boolean;
}): ConnectorPlugin<ParamsWithCharacters, AssetResult> {
	return {
		name: "character-assets",
		reads: voices
			? []
			: [
					(element, { canvas }) => {
						const reads: Record<string, string> = {};
						for (const name of referencedImageNames(element)) {
							const asset = findImageAsset(canvas, name);
							if (!asset) continue;
							reads["asset id: " + name] = asset.id;
							reads["asset role: " + name] =
								asset.type === "asset_avatar"
									? "identity"
									: asset.type === "asset_prop"
										? "prop"
										: "environment";
							const scale = getPromptText(asset).match(
								/(?:^|\s)Scale:\s*([^\n.]+(?:\.\d+[^\n.]*)*)/i,
							)?.[1];
							if (scale) reads["scale: " + name] = scale;
						}
						return reads;
					},
				],
		dependencies: voices
			? [shownImages, speakerVoices(referencedImageNames)]
			: [shownImages, placedProp],
		afterGenerate(result) {
			return !voices && result.imageUrl
				? { ...result, visualReview: "pending" }
				: result;
		},
		beforeGenerate({ noxView, ...params }, ctx) {
			let prompt = voices ? params.prompt : linkedShot(params.prompt);
			const placed = Object.keys(ctx.dependencies ?? {}).find((key) =>
				key.startsWith("placed prop: "),
			);
			if (!voices && placed && ctx.dependencies?.[placed]?.imageUrl) {
				const name = placed.slice("placed prop: ".length);
				prompt = prompt.replace(
					new RegExp(
						"\\b" +
							escapeRegExp(name) +
							"(?=\\s+(?:sits|rests|stands|lies)\\b)",
						"i",
					),
					() => "{{" + name + "}}",
				);
				ctx = {
					...ctx,
					dependencies: {
						...ctx.dependencies,
						[imageLabel(name)]: ctx.dependencies[placed],
					},
				};
			}
			// The provider accepts this as a named visual asset list. Props and locations
			// use the same { name, avatarUrl } shape as characters.
			const characters = referencedNames(prompt)
				.map((name) =>
					characterOf(ctx, name, voices ? undefined : params.prompt, noxView),
				)
				.filter((character) => isPictured(character) || isVoiced(character));
			if (!voices && (params as { provider?: string }).provider) {
				const missing = referencedNames(prompt).filter(
					(name) => !characters.some((c) => c.name === name && c.avatarUrl),
				);
				if (missing.length)
					throw new Error("Thiếu ảnh tham chiếu: " + missing.join(", "));
			}
			if (characters.length === 0) return { ...params, prompt };

			const scale = characters.flatMap(({ name }) =>
				ctx.reads?.["scale: " + name]
					? [name + " = " + ctx.reads["scale: " + name]]
					: [],
			);
			if (scale.length)
				prompt += " Fixed scale in adult heights: " + scale.join("; ") + ".";
			return { ...params, prompt, characterAssets: characters };
		},
	};
}
