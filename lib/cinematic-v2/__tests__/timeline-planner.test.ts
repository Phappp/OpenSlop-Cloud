import { describe, expect, it } from "vitest";
import { AlignmentSchema, StoryPackageSchema } from "../contracts";
import { planSmartTimeline } from "../timeline-planner";
import { toSrt, toVtt } from "../subtitle-export";

const story = StoryPackageSchema.parse({
	schema_version: "story.v2",
	story_id: "lighthouse",
	source_locale: "en-US",
	target_locale: "en-US",
	title: "Lighthouse",
	beats: Array.from({ length: 6 }, (_, index) => ({
		beat_id: `b${index + 1}`,
		order: index + 1,
		narration: `Beat ${index + 1}`,
		visual_intent: `Visual ${index + 1}`,
		emotion: index < 2 ? "unease" : index < 5 ? "fear" : "relief",
		intensity: index / 5,
		function: index === 0 ? "hook" : index === 5 ? "resolution" : "escalation",
		importance: 0.8,
	})),
});

const alignment = AlignmentSchema.parse({
	schema_version: "alignment.v2",
	voice_asset_id: "voice-1",
	sample_rate: 48_000,
	duration_samples: 48_000 * 78,
	segments: Array.from({ length: 6 }, (_, index) => ({
		segment_id: `seg-${index + 1}`,
		beat_id: `b${index + 1}`,
		text: `This is segment ${index + 1}.`,
		start_sample: index * 48_000 * 13,
		end_sample: (index + 1) * 48_000 * 13,
	})),
});

const assets = story.beats.flatMap((beat, beatIndex) =>
	Array.from({ length: 4 }, (_, index) => ({
		assetId: `asset-${beatIndex + 1}-${index + 1}`,
		beatId: beat.beat_id,
		shotType: (["establishing", "wide", "medium", "reaction"] as const)[index],
		visualIntent: `${beat.visual_intent} angle ${index + 1}`,
		preferredMotionTier: "A1" as const,
		rightsApproved: true,
	})),
);

describe("smart timeline planner", () => {
	it("uses actual narration duration, creates a bounded shot plan and retention evidence", () => {
		const result = planSmartTimeline({
			projectId: "project-1",
			revision: 1,
			locale: "en-US",
			voiceAssetId: "voice-1",
			story,
			alignment,
			assets,
			profile: "balanced",
		});
		expect(result.timeline.duration_frames).toBe(78 * 24 + 6);
		expect(result.timeline.shots).toHaveLength(24);
		expect(result.timeline.shots[0].start_frame).toBe(0);
		expect(result.timeline.shots.at(-1)?.end_frame).toBe(
			result.timeline.duration_frames,
		);
		expect(result.timeline.audio_cues[0].end_ms).toBe(78_000);
		expect(result.retention.coverage).toBe(1);
		expect(result.retention.score).not.toBeNull();
		expect(result.retention.components).toHaveLength(8);
	});

	it("rejects an unapproved asset instead of silently falling back", () => {
		expect(() =>
			planSmartTimeline({
				projectId: "project-1",
				revision: 1,
				locale: "en-US",
				voiceAssetId: "voice-1",
				story,
				alignment,
				assets: assets.map((asset) => ({ ...asset, rightsApproved: false })),
			}),
		).toThrow("No approved visual asset");
	});

	it("holds through an alignment pause instead of leaving a video gap", () => {
		const gap = 4_800;
		const gappedAlignment = AlignmentSchema.parse({
			...alignment,
			duration_samples: alignment.duration_samples + gap,
			segments: alignment.segments.map((segment, index) =>
				index === 0
					? segment
					: {
							...segment,
							start_sample: segment.start_sample + gap,
							end_sample: segment.end_sample + gap,
						},
			),
		});
		const result = planSmartTimeline({
			projectId: "project-1",
			revision: 1,
			locale: "en-US",
			voiceAssetId: "voice-1",
			story,
			alignment: gappedAlignment,
			assets,
		});
		expect(
			result.timeline.shots.every(
				(shot, index) =>
					index === 0 ||
					shot.start_frame === result.timeline.shots[index - 1].end_frame,
			),
		).toBe(true);
	});

	it("exports valid SRT and VTT timestamps", () => {
		const cues = [{ cue_id: "c1", start_ms: 0, end_ms: 1234, text: "Hello" }];
		expect(toSrt(cues)).toContain("00:00:00,000 --> 00:00:01,234");
		expect(toVtt(cues)).toContain("WEBVTT");
		expect(toVtt(cues)).toContain("00:00:00.000 --> 00:00:01.234");
	});
});
