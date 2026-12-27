import type { Descendant } from "slate";
import { getMotion } from "@/lib/canvas/element-attributes";
import { isForeground, isSpeech } from "@/lib/canvas/guards";
import { isScene } from "@/lib/canvas/scenes";
import { spokenWords } from "@/lib/canvas/spoken-words";
import { getElementBodyText } from "@/lib/canvas/osml-serializer";
import { referencedNames } from "@/lib/connectors/name-refs";
import {
	estimateSpeechSec,
	videoLengthBudget,
	type VideoLength,
} from "@/lib/project/video-length";

/** Advisory only. Never enqueue work or rewrite an authored shot count. */
export function illustrationPlan(
	nodes: Descendant[],
	length: VideoLength,
	speechSeconds: (id: string) => number | undefined,
) {
	const scenes = nodes.filter(isScene);
	const duplicates: number[] = [],
		longHolds: number[] = [],
		missing: number[] = [];
	let seconds = 0,
		demand = 0,
		images = 0,
		measured = 0;
	const seen = new Set<string>();
	for (const [i, scene] of scenes.entries()) {
		const stills = scene.children.filter((e) => e.type === "image");
		if (scene.children.some((e) => e.type === "video")) continue;
		const voices = scene.children.filter(isSpeech);
		const duration = voices.reduce((total, el) => {
			const actual = speechSeconds(el.id);
			if (actual && Number.isFinite(actual) && actual > 0) {
				measured++;
				return total + actual;
			}
			return total + estimateSpeechSec(spokenWords(el));
		}, 0);
		if (!stills.length && duration) missing.push(i + 1);
		images += stills.length;
		const prompts = stills.map((e) =>
			getElementBodyText(e).trim().replace(/\s+/g, " ").toLowerCase(),
		);
		for (const p of prompts) {
			if (p && seen.has(p)) duplicates.push(i + 1);
			seen.add(p);
		}
		const text = prompts.join(" ");
		const changes = (
			text.match(
				/\b(?:(?:then|suddenly|meanwhile)(?:\s+reveals?)?|reveals?)\b|sau đó|đột nhiên/gu,
			) ?? []
		).length;
		const complex = referencedNames(text).length >= 3 || changes > 0;
		const moving = stills.some((e) => getMotion(e) !== "none");
		const hold = (complex ? 2.8 : 3.6) + (moving ? 1 : 0);
		if (duration > (stills.length || 1) * hold * 1.55) longHolds.push(i + 1);
		seconds += duration;
		demand += Math.max(duration / hold, changes ? changes + 1 : 0);
	}
	if (!images || !seconds) return "";
	const budget = videoLengthBudget(length);
	const target = Math.max(seconds, budget?.minSec ?? 0);
	const desired = Math.ceil((demand * target) / seconds);
	return [
		`Illustration plan: ${images} stills, ${seconds.toFixed(1)}s speech (${measured} clips measured). Aim for about ${desired} distinct visuals across ${Math.round(target)}s. Respect explicit user counts and durations.`,
		"Group lines sharing one action. Cut to an object, consequence or reaction when the visible state changes. Never count a zoom as a new illustration.",
		missing.length ? "No visual in spoken scenes: " + missing.join(", ") : "",
		longHolds.length ? "Review long holds: " + longHolds.join(", ") : "",
		duplicates.length
			? "Repeated prompt in scenes: " + duplicates.join(", ")
			: "",
	]
		.filter(Boolean)
		.join(" ");
}

export function pacingFeedback(nodes: Descendant[]): string {
	const scenes = nodes.filter(isScene);
	if (!scenes.some((scene) => scene.children.some(isSpeech))) return "";
	const issues: string[] = [];
	for (const [index, scene] of scenes.entries()) {
		const beats = scene.children.filter(
			(el) => isForeground(el) || isSpeech(el),
		);
		if (!beats.length) continue;
		const reasons: string[] = [];
		if (scene.children.some((el) => el.type === "music" || el.type === "sound"))
			reasons.push("music or sound element");
		if (beats.length !== 2 || beats[0].type !== "image" || !isSpeech(beats[1]))
			reasons.push("expected one image then one speech");
		if (beats.some((el) => el.type === "video")) reasons.push("video clip");
		if (beats.some((el) => el.type === "image" && getMotion(el) !== "none"))
			reasons.push("camera motion");
		const words = beats
			.filter(isSpeech)
			.reduce((n, el) => n + spokenWords(el), 0);
		if (words > 10) reasons.push(`${words} words`);
		if (reasons.length)
			issues.push(`Scene ${index + 1}: ${reasons.join(", ")}`);
	}
	if (!issues.length) return "";
	return `Last Signal pacing check (${issues.length} scenes flagged): ${issues.slice(0, 20).join("; ")}. Unless the user requested otherwise, read_script and edit_script before generation. Preserve narration verbatim, split at natural pauses into 5–10 word beats, each in a separate scene with a distinct <image motion="none"> before speech. Keep character references. Allow intentional pauses and reveals.`;
}
