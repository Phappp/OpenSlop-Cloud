import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
	assertValidTimeline,
	TimelineSchema,
	type Alignment,
	type StoryPackage,
	type Timeline,
	type TimelineShot,
} from "./contracts";
import { FrameClock, type RationalFps } from "./frame-clock";
import { chooseSupportedMotionTier } from "./motion-tier";
import { retentionAudit, type RetentionAudit } from "./retention";

export type VisualCandidate = {
	assetId: string;
	beatId: string;
	shotType: TimelineShot["shot_type"];
	visualIntent: string;
	characterIds?: string[];
	importance?: number;
	preferredMotionTier?: "A0" | "A1" | "A2" | "A3" | "A4";
	allowReframe?: boolean;
	rightsApproved: boolean;
};

export const VisualCandidateSchema = z.object({
	assetId: z.string().min(1),
	beatId: z.string().min(1),
	shotType: z.enum([
		"establishing",
		"wide",
		"medium",
		"closeup",
		"extreme_closeup",
		"insert",
		"reaction",
		"pov",
	]),
	visualIntent: z.string().min(1),
	characterIds: z.array(z.string().min(1)).optional(),
	importance: z.number().min(0).max(1).optional(),
	preferredMotionTier: z.enum(["A0", "A1", "A2", "A3", "A4"]).optional(),
	allowReframe: z.boolean().optional(),
	rightsApproved: z.boolean(),
});

export type TimelinePlannerOptions = {
	projectId: string;
	revision: number;
	locale: string;
	voiceAssetId: string;
	story: StoryPackage;
	alignment: Alignment;
	assets: readonly VisualCandidate[];
	fps?: RationalFps;
	canvas?: { width: number; height: number };
	profile?: "cpu-lite" | "balanced" | "cinematic-high" | "preview";
	targetAverageShotSeconds?: number;
	intentionalTailSeconds?: number;
	lockedShots?: readonly TimelineShot[];
};

export type TimelinePlanResult = {
	timeline: Timeline;
	retention: RetentionAudit;
	warnings: string[];
};

const DEFAULT_CANVAS = { width: 1920, height: 1080 };
function segmentSamplesForBeat(
	alignment: Alignment,
	beatId: string,
): { start: number; end: number } | undefined {
	const segments = alignment.segments.filter(
		(segment) => segment.beat_id === beatId,
	);
	if (segments.length === 0) return undefined;
	return {
		start: Math.min(...segments.map((segment) => segment.start_sample)),
		end: Math.max(...segments.map((segment) => segment.end_sample)),
	};
}

function chooseBoundarySamples(
	start: number,
	end: number,
	shotCount: number,
	alignment: Alignment,
): number[] {
	if (shotCount <= 1) return [start, end];
	const wordEnds = alignment.segments
		.flatMap((segment) => segment.words.map((word) => word.end_sample))
		.filter((sample) => sample > start && sample < end)
		.sort((a, b) => a - b);
	const boundaries = [start];
	for (let index = 1; index < shotCount; index++) {
		const target = start + ((end - start) * index) / shotCount;
		const nearest = wordEnds.reduce<number | undefined>((best, sample) => {
			if (best === undefined) return sample;
			return Math.abs(sample - target) < Math.abs(best - target)
				? sample
				: best;
		}, undefined);
		const fallback = Math.round(target);
		const candidate = nearest ?? fallback;
		const previous = boundaries[boundaries.length - 1];
		if (previous !== undefined && candidate > previous && candidate < end)
			boundaries.push(candidate);
	}
	boundaries.push(end);
	return boundaries;
}

function tierFor(
	candidate: VisualCandidate,
	profile: TimelinePlannerOptions["profile"],
): {
	tier: NonNullable<VisualCandidate["preferredMotionTier"]>;
	warnings: string[];
} {
	const requested = candidate.preferredMotionTier ?? "A1";
	const selection = chooseSupportedMotionTier({
		requested,
		profile:
			profile === "cinematic-high"
				? "cinematic-high"
				: profile === "balanced"
					? "balanced"
					: profile === "preview"
						? "preview"
						: "cpu-lite",
	});
	return { tier: selection.selected, warnings: selection.warnings };
}

export function planSmartTimeline(
	options: TimelinePlannerOptions,
): TimelinePlanResult {
	const fps = options.fps ?? { num: 24, den: 1 };
	const clock = new FrameClock(fps);
	const canvas = options.canvas ?? DEFAULT_CANVAS;
	const targetShotSeconds = options.targetAverageShotSeconds ?? 4;
	const tailSeconds = options.intentionalTailSeconds ?? 0.25;
	const voiceDurationSeconds =
		options.alignment.duration_samples / options.alignment.sample_rate;
	const totalFrames = clock.ceilDurationFrames(
		voiceDurationSeconds,
		tailSeconds,
	);
	const warnings: string[] = [];
	const locked = new Map(
		(options.lockedShots ?? []).map((shot) => [shot.shot_id, shot]),
	);
	const shots: TimelineShot[] = [];

	for (const [beatIndex, beat] of options.story.beats.entries()) {
		const span = segmentSamplesForBeat(options.alignment, beat.beat_id);
		if (!span) {
			warnings.push(`Beat ${beat.beat_id} has no alignment span`);
			continue;
		}
		const startFrame = clock.secondsToFrames(
			span.start / options.alignment.sample_rate,
			"round",
		);
		const endFrame = clock.secondsToFrames(
			span.end / options.alignment.sample_rate,
			"round",
		);
		const durationSeconds = Math.max(
			0,
			(endFrame - startFrame) / clock.framesPerSecond,
		);
		const shotCount = Math.max(
			1,
			Math.ceil(durationSeconds / targetShotSeconds),
		);
		const boundaries = chooseBoundarySamples(
			span.start,
			span.end,
			shotCount,
			options.alignment,
		).map((sample) =>
			clock.secondsToFrames(sample / options.alignment.sample_rate, "round"),
		);
		const usableAssets = options.assets.filter(
			(asset) => asset.beatId === beat.beat_id && asset.rightsApproved,
		);
		if (usableAssets.length === 0)
			throw new Error(`No approved visual asset for beat ${beat.beat_id}`);
		for (let index = 0; index < boundaries.length - 1; index++) {
			const shotId = `shot-${String(beatIndex + 1).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`;
			const candidate = usableAssets[index % usableAssets.length];
			const motion = tierFor(candidate, options.profile);
			warnings.push(
				...motion.warnings.map((warning) => `${shotId}: ${warning}`),
			);
			if (index >= usableAssets.length && !candidate.allowReframe)
				warnings.push(
					`${shotId} reuses ${candidate.assetId} without an explicit reframe allowance`,
				);
			const generated: TimelineShot = {
				shot_id: shotId,
				beat_ids: [beat.beat_id],
				start_frame: boundaries[index],
				end_frame: boundaries[index + 1],
				asset_id: candidate.assetId,
				character_ids: candidate.characterIds ?? [],
				shot_type: candidate.shotType,
				visual_intent: candidate.visualIntent,
				motion: {
					tier: motion.tier,
					keyframes: [
						{ t: 0, x: 0.5, y: 0.5, zoom: 1.02 },
						{
							t: 1,
							x: 0.5,
							y: 0.5,
							zoom: candidate.preferredMotionTier === "A0" ? 1.02 : 1.08,
						},
					],
					effect_ids: [],
					provider_options: {},
				},
				transition_out: { type: "cut", frames: 0 },
				locked: false,
			};
			shots.push(locked.get(shotId) ?? generated);
		}
	}
	if (shots.length === 0)
		throw new Error("Cannot plan a timeline without aligned beats");
	// Narration may contain intentional pauses between aligned beats. Video remains continuous:
	// the adjacent shot holds through a pause instead of creating a black/gapped frame range.
	let cursor = 0;
	for (let index = 0; index < shots.length; index++) {
		const shot = shots[index];
		const remainingShots = shots.length - index - 1;
		const proposedEnd =
			index === shots.length - 1
				? totalFrames
				: Math.max(cursor + 1, shot.end_frame);
		const endFrame = Math.min(proposedEnd, totalFrames - remainingShots);
		if (shot.start_frame !== cursor)
			warnings.push(
				`${shot.shot_id} boundary normalized to keep video coverage continuous`,
			);
		shots[index] = { ...shot, start_frame: cursor, end_frame: endFrame };
		cursor = endFrame;
	}
	if (cursor !== totalFrames)
		throw new Error(
			"Unable to cover the entire V2 timeline without invalid shot durations",
		);
	const timeline = TimelineSchema.parse({
		schema_version: "timeline.v2",
		project_id: options.projectId,
		revision: options.revision,
		locale: options.locale,
		fps,
		canvas,
		duration_frames: totalFrames,
		voice_asset_id: options.voiceAssetId,
		shots,
		audio_cues: [
			{
				cue_id: `narration-${options.revision}`,
				track: "narration",
				asset_id: options.voiceAssetId,
				start_ms: 0,
				end_ms: Math.round(voiceDurationSeconds * 1000),
				gain_db: 0,
			},
		],
		subtitles: options.alignment.segments.map((segment) => ({
			cue_id: `caption-${segment.segment_id}`,
			start_ms: Math.round(
				(segment.start_sample / options.alignment.sample_rate) * 1000,
			),
			end_ms: Math.round(
				(segment.end_sample / options.alignment.sample_rate) * 1000,
			),
			text: segment.text,
		})),
		metadata: {
			planner: "deterministic-v2",
			intentional_tail_ms: Math.round(tailSeconds * 1000),
			planner_run_id: randomUUID(),
		},
	});
	assertValidTimeline(timeline, {
		beatIds: new Set(options.story.beats.map((beat) => beat.beat_id)),
		assetIds: new Set(options.assets.map((asset) => asset.assetId)),
	});
	const retention = retentionAudit(options.story, timeline);
	return { timeline, retention, warnings };
}
