import { spokenText } from "@/lib/voice-cues";
import type { Descendant } from "slate";
import { CONTENT_TYPES } from "@/lib/canvas/types";
import { isScene } from "@/lib/canvas/scenes";
import { getPromptText } from "@/lib/generation/inputs";
import { getPrimaryUrl } from "@/lib/connectors/asset-url";
import type { ElementSnapshot } from "@/lib/generation/snapshots";
import type { ResolvedElement } from "./types";
import {
	getLoop,
	getLoops,
	getMotion,
	getVolume,
} from "../canvas/element-attributes";
import { elementTrim } from "./clip-trim";

export function resolveElements(
	nodes: Descendant[],
	getSnapshot: (id: string) => ElementSnapshot,
): ResolvedElement[] {
	const resolved: ResolvedElement[] = [];

	for (const [sceneIndex, scene] of nodes.filter(isScene).entries()) {
		for (const element of scene.children) {
			const snapshot = getSnapshot(element.id);
			if (!snapshot.result || snapshot.result.visualReview === "rejected")
				continue;

			const spec = CONTENT_TYPES[element.type];
			const url = getPrimaryUrl(snapshot.result, spec.outputKind);
			if (!url) continue;

			const { durationSec: mediaDurationSec, textTimestamps } = snapshot.result;
			const cleanCaptions =
				element.type === "speech"
					? textTimestamps
							?.map((c) => ({ ...c, text: spokenText(c.text) }))
							.filter((c) => c.text.trim())
					: textTimestamps;
			const trim = elementTrim(element, mediaDurationSec);

			resolved.push({
				id: element.id,
				type: element.type,
				role: spec.role,
				layer: spec.layer,
				sceneId: scene.id,
				sceneNumber: sceneIndex + 1,
				prompt: getPromptText(element),
				url,
				...(element.type === "image" && snapshot.result.framing
					? { framing: snapshot.result.framing }
					: {}),
				...trim,
				mediaDurationSec,
				loops: getLoops(element),
				loop: getLoop(element),
				volume: getVolume(element),
				motion: getMotion(element),
				...(element.type === "image" && element.layoutAttributes?.cutAtWord
					? { cutAtWord: Number(element.layoutAttributes.cutAtWord) }
					: {}),
				captions: cleanCaptions?.length ? cleanCaptions : undefined,
			});
		}
	}

	return resolved;
}
