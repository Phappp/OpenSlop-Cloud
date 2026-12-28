import { Descendant } from "slate";
import { nameRef } from "@/lib/connectors/name-refs";
import type { CanvasElement } from "./types";
import { isScene } from "./scenes";
import { isAssetElement, isNameRef } from "./guards";
import { sceneMarker, withoutCaretMarker } from "./constants";
import { flatAttributes } from "./element-attributes";
import { escapeXml } from "./xml-escape";

export function getElementText(element: CanvasElement): string {
	if (element.type === "speech") {
		let result = "",
			active: string | undefined;
		for (const child of element.children) {
			const text = isNameRef(child) ? nameRef(child.name) : child.text;
			const tone = isNameRef(child) ? undefined : child.tone;
			if (!withoutCaretMarker(text)) {
				result += text;
				continue;
			}
			if (tone !== active) {
				if (active) result += "[/tone]";
				active = tone;
				if (active) result += "[tone=" + active + "]";
			}
			result += text;
		}
		return result + (active ? "[/tone]" : "");
	}
	return element.children
		.map((child) => (isNameRef(child) ? nameRef(child.name) : child.text))
		.join("");
}

/** What the user actually typed, with the caret marker leaf left behind. */
export function getElementBodyText(element: CanvasElement): string {
	return withoutCaretMarker(getElementText(element));
}

function serializeElement(element: CanvasElement): string {
	const attrString = Object.entries({
		id: element.id,
		...flatAttributes(element),
	})
		.map(([key, value]) => ` ${key}="${escapeXml(value)}"`)
		.join("");
	return `<${element.type}${attrString}>${escapeXml(getElementBodyText(element))}</${element.type}>\n`;
}

/** The whole document: the assets, then each scene under its marker. */
export function serializeOSMLWithScenes(descendants: Descendant[]): string {
	const scenes = descendants
		.filter(isScene)
		.map(
			(scene, index) =>
				sceneMarker(index + 1) + scene.children.map(serializeElement).join(""),
		);
	return [
		...descendants.filter(isAssetElement).map(serializeElement),
		...scenes,
	]
		.join("")
		.trim();
}
