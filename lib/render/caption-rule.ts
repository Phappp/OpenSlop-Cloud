import {
	groupIntoLines,
	type CaptionLine,
} from "@/lib/captions/caption-layout";
import { playedTrim, trimCaptions } from "./clip-trim";
import { allSequences } from "./sequences";
import type { RenderLayout, Sequence } from "./types";

export type CaptionSequence = Sequence & {
	/** Timed from the element's start, as its words are. */
	line: CaptionLine;
};

const sceneIdsOf = (sequences: Sequence[]) =>
	new Set(sequences.map(({ element }) => element.sceneId));

const isVideoInSpokenScene = (
	{ element }: Sequence,
	spokenScenes: Set<string>,
) => element.type === "video" && spokenScenes.has(element.sceneId);

function captionLines(
	sequence: Sequence,
	lineMs: number,
	storyPacing?: boolean,
): CaptionSequence[] {
	const { element, start } = sequence;
	if (!element.captions) return [];
	const { trimIndexOffset, words } = trimCaptions(
		element.captions,
		playedTrim(sequence),
	);
	const lines = groupIntoLines(words, lineMs, trimIndexOffset);
	const last = lines.at(-1);
	const previous = lines.at(-2);
	if (
		storyPacing &&
		lineMs >= 800 &&
		last &&
		previous &&
		last.durationMs < 600 &&
		(last.tokens.at(-1)?.toMs ?? Infinity) -
			(previous.tokens.at(-1)?.toMs ?? -Infinity) <
			800 &&
		[...previous.tokens, ...last.tokens].map((t) => t.text).join(" ").length <=
			45
	) {
		previous.tokens.push(...last.tokens);
		previous.durationMs = last.startMs + last.durationMs - previous.startMs;
		lines.pop();
	}
	return lines.map((line) => ({
		element,
		line,
		start: start + line.startMs / 1000,
		duration: line.durationMs / 1000,
		minDuration: 0,
	}));
}

export function layoutCaptions(
	layout: Pick<
		RenderLayout,
		"series" | "sequences" | "captions" | "captionStyle" | "storyPacing"
	>,
): CaptionSequence[] {
	if (!layout.captions) return [];
	const sequences = allSequences(layout);
	const scenesWithCaptionedSpeech = sceneIdsOf(
		sequences.filter(
			({ element }) => element.captions && element.type === "speech",
		),
	);
	return sequences
		.filter(
			(sequence) => !isVideoInSpokenScene(sequence, scenesWithCaptionedSpeech),
		)
		.flatMap((sequence) =>
			captionLines(sequence, layout.captionStyle.lineMs, layout.storyPacing),
		)
		.sort((a, b) => a.start - b.start);
}
