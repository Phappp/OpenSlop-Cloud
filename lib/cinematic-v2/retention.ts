import type { Timeline, StoryPackage } from "./contracts";

export type RetentionComponent = {
	name:
		| "hook_clarity"
		| "semantic_sync"
		| "pacing"
		| "shot_variety"
		| "motion_events"
		| "emotion_arc"
		| "audio_subtitle_clarity"
		| "ending";
	weight: number;
	value: number | null;
	evidence: string;
	needsReview: boolean;
};

export type RetentionAudit = {
	score: number | null;
	coverage: number;
	provisional: boolean;
	finalEligible: boolean;
	components: RetentionComponent[];
	findings: string[];
};

const component = (
	name: RetentionComponent["name"],
	weight: number,
	value: number | null,
	evidence: string,
	needsReview = false,
): RetentionComponent => ({ name, weight, value, evidence, needsReview });

export function retentionAudit(
	story: StoryPackage,
	timeline: Timeline,
): RetentionAudit {
	const firstBeat = story.beats[0];
	const lastBeat = story.beats.at(-1);
	const firstShot = timeline.shots[0];
	const shotTypes = new Set(timeline.shots.map((shot) => shot.shot_type));
	const durations = timeline.shots.map(
		(shot) =>
			(shot.end_frame - shot.start_frame) /
			(timeline.fps.num / timeline.fps.den),
	);
	const pacingPasses = timeline.shots.filter((shot, index) => {
		const duration = durations[index];
		const shortShot =
			["action", "insert", "reaction"].includes(shot.shot_type) ||
			["insert", "reaction"].includes(shot.shot_type);
		return shortShot
			? duration >= 1.5 && duration <= 4
			: duration >= 4 || Boolean(shot.hold_reason);
	}).length;
	const components: RetentionComponent[] = [
		component(
			"hook_clarity",
			0.2,
			firstBeat && firstBeat.function === "hook" && firstShot?.visual_intent
				? 1
				: firstBeat
					? 0.5
					: null,
			firstBeat?.function === "hook"
				? "First beat is marked hook"
				: "No explicit hook beat",
			firstBeat?.function !== "hook",
		),
		component(
			"semantic_sync",
			0.2,
			story.beats.length > 0 &&
				timeline.shots.every((shot) => shot.beat_ids.length > 0)
				? 1
				: null,
			`${timeline.shots.length} shots reference beat IDs`,
		),
		component(
			"pacing",
			0.15,
			timeline.shots.length > 0 ? pacingPasses / timeline.shots.length : null,
			`${pacingPasses}/${timeline.shots.length} shots are in their duration band`,
		),
		component(
			"shot_variety",
			0.1,
			timeline.shots.length > 1 ? Math.min(1, shotTypes.size / 4) : null,
			`${shotTypes.size} distinct shot types`,
		),
		component(
			"motion_events",
			0.1,
			timeline.shots.length > 0
				? timeline.shots.filter(
						(shot) => shot.motion.tier !== "A0" || shot.hold_reason,
					).length / timeline.shots.length
				: null,
			"Motion is measured from declared motion tier, not inferred from pixels",
		),
		component(
			"emotion_arc",
			firstBeat && lastBeat ? 0.1 : 0.1,
			firstBeat && lastBeat ? 1 : null,
			firstBeat && lastBeat
				? `${firstBeat.function} → ${lastBeat.function}`
				: "Missing story endpoints",
		),
		component(
			"audio_subtitle_clarity",
			0.1,
			timeline.audio_cues.some((cue) => cue.track === "narration") ? 1 : null,
			`${timeline.audio_cues.filter((cue) => cue.track === "narration").length} narration cues; ${timeline.subtitles.length} subtitle cues`,
		),
		component(
			"ending",
			0.05,
			lastBeat?.function === "resolution" ? 1 : lastBeat ? 0.5 : null,
			lastBeat?.function === "resolution"
				? "Last beat is marked resolution"
				: "Resolution is not explicit",
			lastBeat?.function !== "resolution",
		),
	];
	const known = components.filter((item) => item.value !== null);
	const coverage = known.reduce((sum, item) => sum + item.weight, 0);
	const score =
		coverage > 0
			? (100 *
					known.reduce(
						(sum, item) => sum + item.weight * (item.value ?? 0),
						0,
					)) /
				coverage
			: null;
	const findings = components
		.filter((item) => item.needsReview)
		.map((item) => `${item.name}: ${item.evidence}`);
	return {
		score,
		coverage,
		provisional: coverage < 1,
		finalEligible:
			coverage >= 0.8 &&
			!components.some((item) => item.value === null && item.weight >= 0.2),
		components,
		findings,
	};
}
