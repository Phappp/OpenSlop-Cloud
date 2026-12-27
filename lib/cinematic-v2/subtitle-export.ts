import type { TimelineSubtitle } from "./subtitle-types";

export type SubtitleCue = TimelineSubtitle;

const timestamp = (milliseconds: number, decimal: "," | "."): string => {
	const hours = Math.floor(milliseconds / 3_600_000);
	const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
	const seconds = Math.floor((milliseconds % 60_000) / 1000);
	const millis = milliseconds % 1000;
	return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}${decimal}${String(millis).padStart(3, "0")}`;
};

function sortedCues(cues: readonly SubtitleCue[]): SubtitleCue[] {
	return [...cues].sort(
		(a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms,
	);
}

export function toSrt(cues: readonly SubtitleCue[]): string {
	return sortedCues(cues)
		.map(
			(cue, index) =>
				`${index + 1}\n${timestamp(cue.start_ms, ",")} --> ${timestamp(cue.end_ms, ",")}\n${cue.text.trim()}\n`,
		)
		.join("\n");
}

export function toVtt(cues: readonly SubtitleCue[]): string {
	return `WEBVTT\n\n${sortedCues(cues)
		.map(
			(cue) =>
				`${timestamp(cue.start_ms, ".")} --> ${timestamp(cue.end_ms, ".")}\n${cue.text.trim()}\n`,
		)
		.join("\n")}`;
}
