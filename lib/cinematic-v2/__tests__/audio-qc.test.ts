import { describe, expect, it } from "vitest";
import { assessAudioMetrics, parseEbur128Output } from "../audio-qc";
import { buildV2QcReport, canExportV2 } from "../quality-control";
import { TimelineSchema } from "../contracts";

const output = `
  I:             -14.2 LUFS
  LRA:             7.1 LU
  Peak:           -1.6 dBFS
`;

const timeline = TimelineSchema.parse({
	schema_version: "timeline.v2",
	project_id: "p1",
	revision: 1,
	locale: "en-US",
	fps: { num: 24, den: 1 },
	canvas: { width: 1920, height: 1080 },
	duration_frames: 24,
	voice_asset_id: "voice-1",
	shots: [
		{
			shot_id: "s1",
			beat_ids: ["b1"],
			start_frame: 0,
			end_frame: 24,
			asset_id: "a1",
			shot_type: "wide",
			visual_intent: "wide",
			motion: {
				tier: "A1",
				keyframes: [
					{ t: 0, x: 0.5, y: 0.5, zoom: 1 },
					{ t: 1, x: 0.5, y: 0.5, zoom: 1.05 },
				],
			},
			transition_out: { type: "cut", frames: 0 },
			locked: false,
		},
	],
	audio_cues: [],
	subtitles: [],
});

describe("audio and export QC", () => {
	it("ignores the meter readings preceding the integrated report", () => {
		expect(
			parseEbur128Output("I: -70.0 LUFS LRA: 0.0 LU\nSummary:\n" + output),
		).toEqual({
			integratedLufs: -14.2,
			truePeakDbtp: -1.6,
			loudnessRangeLu: 7.1,
		});
	});
	it("parses ebur128 measurements and warns only when outside target", () => {
		const metrics = parseEbur128Output(output);
		expect(metrics).toEqual({
			integratedLufs: -14.2,
			loudnessRangeLu: 7.1,
			truePeakDbtp: -1.6,
		});
		expect(
			assessAudioMetrics({
				...metrics,
				durationSeconds: 1,
				sampleRate: 48_000,
				channels: 2,
			}).every((check) => check.status === "PASS"),
		).toBe(true);
	});

	it("blocks export on a peak failure and reports timeline evidence", () => {
		const report = buildV2QcReport({
			targetArtifact: "output.mp4",
			timeline,
			audio: {
				durationSeconds: 1,
				sampleRate: 48_000,
				channels: 2,
				integratedLufs: -20,
				truePeakDbtp: -0.2,
				loudnessRangeLu: 12,
			},
		});
		expect(report.overall_status).toBe("FAIL");
		expect(canExportV2(report)).toBe(false);
		expect(canExportV2(report, new Set(["audio-true-peak"]))).toBe(false);
		expect(report.checks.map((check) => check.check_id)).toContain(
			"timeline-integrity",
		);
	});
});
