import { z } from "zod";
import type { Descendant } from "slate";
import { isScene } from "@/lib/canvas/scenes";
import { isAssetElement } from "@/lib/canvas/guards";
import {
	getElementBodyText,
	serializeOSMLWithScenes,
} from "@/lib/canvas/osml-serializer";
import { createCanvasElement } from "@/lib/canvas/create-canvas-element";
import { flatAttributes } from "@/lib/canvas/element-attributes";
import { makeNodeId } from "@/lib/canvas/node-utils";
import type { Scene } from "@/lib/canvas/types";

const field = z.union([z.string(), z.array(z.string()).min(2)]);
const story = z
	.array(z.object({ imagePrompt: field, voiceLine: field }).strict())
	.min(1);
export function parsePortableProject(value: unknown) {
	const result = story.safeParse(value);
	if (!result.success)
		throw new Error(
			"Expected a JSON array of scenes with only imagePrompt and voiceLine.",
		);
	return result.data;
}
export function createPortableProject(nodes: Descendant[]) {
	return parsePortableProject(
		nodes.filter(isScene).map((scene) => {
			function read(type: "image" | "speech") {
				const lines = scene.children
					.filter((n) => n.type === type)
					.map(getElementBodyText);
				return lines.length > 1 ? lines : (lines[0] ?? "");
			}
			return { imagePrompt: read("image"), voiceLine: read("speech") };
		}),
	);
}
export function storyScript(data: z.infer<typeof story>, nodes: Descendant[]) {
	const current = nodes.filter(isScene);
	const scenes = data.map(({ imagePrompt, voiceLine }, i): Scene => {
		function build(type: "image" | "speech", value: string | string[]) {
			const previous = current[i]?.children.filter((n) => n.type === type);
			return [value].flat().map((text, j) => {
				const old = previous?.[j];
				if (old && getElementBodyText(old) === text) return old;
				return createCanvasElement(type, {
					text,
					attrs: old ? flatAttributes(old) : undefined,
				});
			});
		}
		return {
			type: "scene",
			id: makeNodeId(),
			children: [...build("image", imagePrompt), ...build("speech", voiceLine)],
		};
	});
	return serializeOSMLWithScenes([...nodes.filter(isAssetElement), ...scenes]);
}
