import type { Descendant } from "slate";
import { getElementBodyText } from "@/lib/canvas/osml-serializer";
import { isScene } from "@/lib/canvas/scenes";
import { getAssets, getImageAssets } from "@/lib/canvas/assets";
import { referencedNames } from "@/lib/connectors/name-refs";
import escapeRegExp from "lodash/escapeRegExp";

const conditions = {
	season: [/\bspring\b/i, /\bsummer\b/i, /\bautumn\b/i, /\bwinter\b/i],
	weather: [
		/\b(snowfall|snowing|blizzard|falling snow)\b/i,
		/\b(rain|raining|downpour|drizzle)\b/i,
		/\b(clear skies|clear sky|sunny|cloudless)\b/i,
		/\b(foggy|dense fog)\b/i,
	],
	time: [
		/\b(dawn|sunrise|morning)\b/i,
		/\b(noon|midday)\b/i,
		/\b(dusk|sunset|evening)\b/i,
		/\b(night|midnight)\b/i,
	],
};
const transition =
	/\b(later|next (?:day|morning|week|season)|day \d+|flashback|time skip|(?:rain|snow|storm|sky|fog) (?:clears|stops|begins|lifts)|turns to|gives way)\b/i;

/** Advisory checks for the English visual prompts written by the Nox template. */
export function sceneImageFeedback(nodes: Descendant[]): string {
	const issues: string[] = [];
	const available = getImageAssets(nodes).map(
		(asset) => asset.generationAttributes?.name,
	);
	const locations = new Set(
		getAssets(nodes)
			.filter((a) => a.type === "asset_location")
			.map((a) => a.generationAttributes?.name),
	);
	const history = new Map<string, { value: number; scene: number }>();
	for (const [index, scene] of nodes.filter(isScene).entries()) {
		const images = scene.children.filter((el) => el.type === "image");
		for (const [shot, image] of images.entries()) {
			const text = getElementBodyText(image);
			const reasons: string[] = [];
			const names = referencedNames(text);
			const hasNox = names.some((name) => /^(Protagonist|Nox)$/i.test(name));
			const view = image.generationAttributes?.noxView;
			if (hasNox && !view && available.includes("Protagonist"))
				reasons.push("choose noxView for the visible pose");
			if (!hasNox && view)
				reasons.push("remove noxView or tag the visible protagonist");
			if (available.length) {
				for (const name of names) {
					if (!available.includes(name))
						reasons.push("unknown visual asset " + name);
				}
			}
			if (image.generationAttributes?.provider === "vastai" && names.length > 3)
				reasons.push("prioritize three visible FLUX references");
			const description = text.replace(/\{\{[^}]+\}\}/g, "");
			const action = description.split(/\bFixed scale\b/i, 1)[0];
			for (const name of available) {
				if (!name || names.includes(name)) continue;
				const literal = new RegExp(
					"(?<![\\p{L}\\p{N}])" + escapeRegExp(name) + "(?![\\p{L}\\p{N}])",
					"iu",
				);
				if (literal.test(action))
					reasons.push(
						"if visible, tag {{" + name + "}} instead of plain text",
					);
			}
			if (transition.test(description)) history.clear();
			for (const place of referencedNames(text).filter((name) =>
				locations.has(name),
			)) {
				for (const [field, patterns] of Object.entries(conditions)) {
					const value = patterns.findIndex((pattern) =>
						pattern.test(description),
					);
					if (value < 0) continue;
					const key = place + ":" + field;
					const previous = history.get(key);
					if (previous && previous.value !== value)
						reasons.push(
							"check " +
								field +
								" at " +
								place +
								" against scene " +
								previous.scene +
								" or state the transition",
						);
					history.set(key, { value, scene: index + 1 });
				}
			}
			if (
				!/\b(wide|establishing|close[ -]?up|detail|medium|full[ -]body|overhead|long shot|panorama|macro|insert|portrait|aerial)\b/i.test(
					text,
				)
			)
				reasons.push("specify framing and subject placement");
			if (
				!/light|shadow|morning|evening|midday|dusk|sunrise|dawn|sunset|noon|night|glow|overcast|sunlit|backlit|moonlit/i.test(
					text,
				)
			)
				reasons.push("specify light or time");
			if (
				/\{\{Protagonist\}\}/i.test(text) &&
				/\b(no people|no characters|uninhabited)\b/i.test(text)
			)
				reasons.push("resolve protagonist tag vs empty view");
			if (
				/\b(holds?|holding|carr(?:y|ies|ying)|grips?|gripping)\b/i.test(text) &&
				!/(hand|palm|finger|arm|shoulder|elbow|backpack|teeth|claw|paw)/i.test(
					text,
				)
			)
				reasons.push("show the contact point or place the object on a surface");
			if (reasons.length)
				issues.push(
					`Scene ${index + 1} image ${shot + 1}: ${reasons.join(", ")}`,
				);
		}
	}
	return issues.length
		? `Scene image review (advisory, respect explicit user choices). Check before generation: ${issues.slice(0, 20).join("; ")}`
		: "";
}
