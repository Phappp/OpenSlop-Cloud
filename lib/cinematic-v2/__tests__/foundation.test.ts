import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	DEFAULT_V2_ENGINE_SETTINGS,
	V2EngineSettingsSchema,
	isV2FlagEnabled,
	resolveV2EngineSettings,
} from "../config";
import {
	TimelineSchema,
	assertValidTimeline,
	validateTimeline,
} from "../contracts";
import { createV2CacheKey, stableJson } from "../cache";
import { FrameClock } from "../frame-clock";
import {
	assertJobTransition,
	canTransitionJob,
	isRetryableError,
	nextAttempt,
} from "../job-state";
import { safeV2LogLine } from "../safe-log";
import { sha256File, writeV2JsonAtomic } from "../artifact-manifest";
import { AssetManifestSchema } from "../contracts";
import { ProjectDataSchema } from "@/lib/project/store";

const timeline = TimelineSchema.parse({
	schema_version: "timeline.v2",
	project_id: "demo_001",
	revision: 1,
	locale: "en-US",
	fps: { num: 24, den: 1 },
	canvas: { width: 1920, height: 1080 },
	duration_frames: 72,
	voice_asset_id: "voice_demo",
	shots: [
		{
			shot_id: "s01",
			beat_ids: ["b01"],
			start_frame: 0,
			end_frame: 72,
			asset_id: "img_storm",
			shot_type: "establishing",
			visual_intent: "Stormy coast",
			motion: {
				tier: "A1",
				keyframes: [
					{ t: 0, x: 0.5, y: 0.5, zoom: 1.02 },
					{ t: 1, x: 0.5, y: 0.5, zoom: 1.08 },
				],
			},
			transition_out: { type: "cut", frames: 0 },
			locked: false,
		},
	],
	audio_cues: [
		{
			cue_id: "v01",
			track: "narration",
			asset_id: "voice_demo",
			start_ms: 0,
			end_ms: 2800,
			gain_db: 0,
		},
	],
	subtitles: [
		{
			cue_id: "c01",
			start_ms: 200,
			end_ms: 2700,
			text: "A storm covered the coast.",
		},
	],
});

describe("cinematic v2 foundation", () => {
	it("keeps an old project legacy when engineSettings is absent", () => {
		const project = ProjectDataSchema.parse({});
		expect(project.engineSettings).toBeUndefined();
		expect(resolveV2EngineSettings(project.engineSettings)).toEqual(
			DEFAULT_V2_ENGINE_SETTINGS,
		);
		expect(isV2FlagEnabled(project.engineSettings, "smartTimeline")).toBe(
			false,
		);
	});

	it("validates a V2 project flag without changing defaults", () => {
		const settings = V2EngineSettingsSchema.parse({
			mode: "v2",
			profileId: "balanced",
			flags: { v2Enabled: true },
		});
		expect(isV2FlagEnabled(settings, "smartTimeline")).toBe(true);
		expect(settings.flags.i2vEnabled).toBe(false);
	});

	it("uses rational frame math and never lets invalid times through", () => {
		const clock = new FrameClock({ num: 30000, den: 1001 });
		expect(clock.secondsToFrames(1, "round")).toBe(30);
		expect(clock.secondsToFrames(1, "ceil")).toBe(30);
		expect(clock.msToFrames(41.7, "ceil")).toBe(2);
		expect(() => clock.secondsToFrames(-1)).toThrow();
	});

	it("produces stable cache keys independent of object key order", () => {
		expect(stableJson({ b: 2, a: 1 })).toBe(stableJson({ a: 1, b: 2 }));
		expect(
			createV2CacheKey({
				projectId: "p",
				revision: 1,
				stage: "voice",
				profile: "balanced",
				adapterVersion: "1",
			}),
		).toMatch(/^[a-f0-9]{64}$/);
	});

	it("accepts contiguous timeline and rejects gaps/overlaps", () => {
		expect(
			validateTimeline(timeline, {
				beatIds: new Set(["b01"]),
				assetIds: new Set(["img_storm"]),
			}),
		).toEqual([]);
		expect(() => assertValidTimeline(timeline)).not.toThrow();
		const invalid = TimelineSchema.parse({
			...timeline,
			shots: [
				{ ...timeline.shots[0], end_frame: 40 },
				{
					...timeline.shots[0],
					shot_id: "s02",
					start_frame: 42,
					end_frame: 72,
				},
			],
		});
		expect(
			validateTimeline(invalid).some((issue) => issue.code === "SHOT_GAP"),
		).toBe(true);
	});

	it("enforces job transitions and bounded retry semantics", () => {
		expect(canTransitionJob("RUNNING", "SUCCEEDED")).toBe(true);
		expect(canTransitionJob("SUCCEEDED", "RUNNING")).toBe(false);
		expect(() => assertJobTransition("SUCCEEDED", "RUNNING")).toThrow();
		expect(nextAttempt(1, true)).toBe(2);
		expect(nextAttempt(2, false)).toBe(2);
		expect(isRetryableError("RENDER_TIMEOUT")).toBe(true);
		expect(isRetryableError("AUTH_FAILED")).toBe(false);
	});

	it("redacts secrets from structured log lines", () => {
		const line = safeV2LogLine({
			level: "info",
			safe_message: "provider checked",
			correlation_id: "corr-1",
			resource_metrics: { apiKey: "do-not-log", rssMb: 10 },
		});
		expect(line).not.toContain("do-not-log");
		expect(line).toContain("[REDACTED]");
		expect(
			JSON.parse(
				safeV2LogLine({
					level: "warn",
					safe_message: "apiKey=hidden token=also-hidden",
					correlation_id: "corr-2",
				}),
			).safe_message,
		).toBe("apiKey=[REDACTED] token=[REDACTED]");
	});

	it("rejects artifact paths that escape their artifact directory", () => {
		const base = {
			asset_id: "asset-1",
			kind: "image" as const,
			sha256: "a".repeat(64),
			source: "fixture",
			rights_status: "approved" as const,
			status: "ready" as const,
		};
		expect(
			AssetManifestSchema.safeParse({
				schema_version: "asset-manifest.v2",
				project_id: "demo-1",
				revision: 1,
				assets: [{ ...base, relative_uri: "../outside.png" }],
			}).success,
		).toBe(false);
	});

	it("writes an artifact atomically and can hash the committed file", async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), "openslop-v2-"));
		try {
			const target = path.join(root, "manifest.json");
			await writeV2JsonAtomic(target, { schema_version: "test", ok: true });
			expect(JSON.parse(await readFile(target, "utf8"))).toEqual({
				schema_version: "test",
				ok: true,
			});
			expect((await sha256File(target)).sha256).toMatch(/^[a-f0-9]{64}$/);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
