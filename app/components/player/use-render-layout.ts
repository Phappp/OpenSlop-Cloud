import { useCallback, useMemo } from "react";
import type { Editor } from "slate";
import { useSlateSelector } from "slate-react";
import type { Scene } from "@/lib/canvas/types";
import { isScene } from "@/lib/canvas/scenes";
import {
	useGenerationQueue,
	useQueueSelector,
} from "@/lib/generation/generation-queue-provider";
import { getLayoutKey } from "@/lib/render/layout-key";
import { resolveElements } from "@/lib/render/resolve";
import { buildRenderLayout } from "@/lib/render/scene-builder";
import { useCaptionStyle } from "@/lib/captions/use-caption-style";
import { useVideoSetting } from "@/lib/project/use-video-setting";
import type { RenderLayout } from "@/lib/render/types";

export function useRenderLayout(editor: Editor): {
	layout: RenderLayout;
	scenes: Scene[];
} {
	const queue = useGenerationQueue();
	const resultVersion = useQueueSelector((q) => q.getResultVersion());
	const transitionType = useVideoSetting("transitionType");
	const storyPacing = useVideoSetting("storyPacing");
	const aspectRatio = useVideoSetting("aspectRatio");
	const captions = useVideoSetting("captions");
	const [captionStyle] = useCaptionStyle();
	const filmGrain = useVideoSetting("filmGrain");
	const rgbSplit = useVideoSetting("rgbSplit");

	// Selecting the key rather than the document keeps every layout consumer off
	// the per-keystroke render path: they update when the rendered video would.
	const layoutKey = useSlateSelector(
		useCallback(
			({ children }: Editor) =>
				getLayoutKey(children, transitionType, storyPacing),
			[transitionType, storyPacing],
		),
	);

	return useMemo(() => {
		const scenes = editor.children.filter(isScene);
		const resolved = resolveElements(scenes, queue.getElementSnapshot);
		return {
			layout: buildRenderLayout(resolved, {
				storyPacing,
				transitionType,
				aspectRatio,
				captions,
				captionStyle,
				filmGrain,
				rgbSplit,
			}),
			scenes,
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		editor,
		layoutKey,
		storyPacing,
		resultVersion,
		transitionType,
		aspectRatio,
		captions,
		captionStyle,
		filmGrain,
		rgbSplit,
		queue,
	]);
}
