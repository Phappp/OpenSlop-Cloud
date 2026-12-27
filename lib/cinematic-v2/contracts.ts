import { z } from "zod";

export const V2_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const V2IdSchema = z.string().regex(V2_ID_PATTERN, "Invalid V2 id");
export const V2FpsSchema = z.object({
	num: z.number().int().positive(),
	den: z.number().int().positive(),
});
export const V2FrameSchema = z.number().int().nonnegative();
export const V2CanvasSchema = z.object({
	width: z.number().int().positive().multipleOf(2),
	height: z.number().int().positive().multipleOf(2),
});

export const StoryBeatSchema = z.object({
	beat_id: V2IdSchema,
	order: z.number().int().positive(),
	narration: z.string().min(1),
	visual_intent: z.string().min(1),
	emotion: z.string().min(1),
	intensity: z.number().min(0).max(1),
	function: z.enum(["hook", "setup", "escalation", "climax", "resolution"]),
	character_ids: z.array(V2IdSchema).default([]),
	prop_ids: z.array(V2IdSchema).default([]),
	location_id: V2IdSchema.optional(),
	importance: z.number().min(0).max(1),
	facts_lock: z.array(z.string()).default([]),
});

export const StoryPackageSchema = z.object({
	schema_version: z.literal("story.v2"),
	story_id: V2IdSchema,
	source_locale: z.string().min(2),
	target_locale: z.string().min(2),
	title: z.string().min(1),
	facts_lock: z.array(z.string()).default([]),
	beats: z.array(StoryBeatSchema).min(1),
});

export const AssetManifestItemSchema = z.object({
	asset_id: V2IdSchema,
	kind: z.enum(["image", "mask", "depth", "clip", "audio", "font"]),
	relative_uri: z
		.string()
		.min(1)
		.refine(
			(value) =>
				!value.includes("\0") &&
				!value.startsWith("/") &&
				!value.startsWith("\\") &&
				!/^[A-Za-z]:[\\/]/.test(value) &&
				!value.split(/[\\/]+/).some((part) => part === ".."),
			"relative_uri must stay inside the artifact directory",
		),
	sha256: z.string().regex(/^[a-f0-9]{64}$/),
	source: z.string().min(1),
	rights_status: z.enum(["unknown", "pending", "approved", "rejected"]),
	license_ref: z.string().optional(),
	model: z.string().optional(),
	generation_inputs_hash: z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional(),
	duration_ms: z.number().int().nonnegative().optional(),
	dimensions: z
		.object({
			width: z.number().int().positive(),
			height: z.number().int().positive(),
		})
		.optional(),
	status: z.enum(["pending", "ready", "stale", "failed"]),
});

export const AssetManifestSchema = z.object({
	schema_version: z.literal("asset-manifest.v2"),
	project_id: V2IdSchema,
	revision: z.number().int().positive(),
	assets: z.array(AssetManifestItemSchema),
});

export const AlignmentWordSchema = z.object({
	text: z.string().min(1),
	start_sample: z.number().int().nonnegative(),
	end_sample: z.number().int().positive(),
	confidence: z.number().min(0).max(1).optional(),
});

export const AlignmentSegmentSchema = z.object({
	segment_id: V2IdSchema,
	beat_id: V2IdSchema,
	text: z.string().min(1),
	start_sample: z.number().int().nonnegative(),
	end_sample: z.number().int().positive(),
	words: z.array(AlignmentWordSchema).default([]),
});

export const AlignmentSchema = z.object({
	schema_version: z.literal("alignment.v2"),
	voice_asset_id: V2IdSchema,
	sample_rate: z.number().int().positive(),
	duration_samples: z.number().int().positive(),
	segments: z.array(AlignmentSegmentSchema).min(1),
});

export const KeyframeSchema = z.object({
	t: z.number().min(0).max(1),
	x: z.number().min(0).max(1),
	y: z.number().min(0).max(1),
	zoom: z.number().min(1).max(2),
	rotation_deg: z.number().min(-10).max(10).optional(),
});

export const TimelineShotSchema = z.object({
	shot_id: V2IdSchema,
	beat_ids: z.array(V2IdSchema).min(1),
	start_frame: V2FrameSchema,
	end_frame: V2FrameSchema,
	asset_id: V2IdSchema,
	character_ids: z.array(V2IdSchema).default([]),
	shot_type: z.enum([
		"establishing",
		"wide",
		"medium",
		"closeup",
		"extreme_closeup",
		"insert",
		"reaction",
		"pov",
	]),
	visual_intent: z.string().min(1),
	motion: z.object({
		tier: z.enum(["A0", "A1", "A2", "A3", "A4"]),
		keyframes: z.array(KeyframeSchema).min(1),
		effect_ids: z.array(V2IdSchema).default([]),
		provider_options: z.record(z.string(), z.unknown()).default({}),
	}),
	transition_out: z.object({
		type: z.enum(["cut", "dissolve", "fade"]),
		frames: V2FrameSchema,
	}),
	locked: z.boolean(),
	hold_reason: z.string().optional(),
});

export const TimelineAudioCueSchema = z.object({
	cue_id: V2IdSchema,
	track: z.enum(["narration", "music", "ambience", "sfx", "impact"]),
	asset_id: V2IdSchema,
	start_ms: z.number().int().nonnegative(),
	end_ms: z.number().int().positive(),
	source_start_ms: z.number().int().nonnegative().optional(),
	gain_db: z.number().min(-80).max(24),
	fade_in_ms: z.number().int().nonnegative().default(0),
	fade_out_ms: z.number().int().nonnegative().default(0),
	loop: z.boolean().default(false),
});

export const TimelineSubtitleSchema = z.object({
	cue_id: V2IdSchema,
	start_ms: z.number().int().nonnegative(),
	end_ms: z.number().int().positive(),
	text: z.string().min(1),
	confidence: z.number().min(0).max(1).optional(),
});

export const TimelineSchema = z.object({
	schema_version: z.literal("timeline.v2"),
	project_id: V2IdSchema,
	revision: z.number().int().positive(),
	locale: z.string().min(2),
	fps: V2FpsSchema,
	canvas: V2CanvasSchema,
	duration_frames: z.number().int().positive(),
	voice_asset_id: V2IdSchema,
	shots: z.array(TimelineShotSchema).min(1),
	audio_cues: z.array(TimelineAudioCueSchema),
	subtitles: z.array(TimelineSubtitleSchema),
	metadata: z.record(z.string(), z.unknown()).default({}),
});

export const V2_STAGE_NAMES = [
	"import",
	"story",
	"voice",
	"timeline",
	"assets",
	"animation",
	"audio",
	"subtitle",
	"render",
	"qc",
	"export",
] as const;

export const V2_JOB_STATES = [
	"DRAFT",
	"PLANNED",
	"QUEUED",
	"RUNNING",
	"REVIEW_REQUIRED",
	"SUCCEEDED",
	"FAILED",
	"CANCELLED",
] as const;

export const V2_STAGE_STATES = [
	"PENDING",
	"RUNNING",
	"SUCCEEDED",
	"FAILED_RETRYABLE",
	"FAILED_TERMINAL",
	"SKIPPED",
	"STALE",
	"CANCELLED",
] as const;

export const V2JobSchema = z.object({
	schema_version: z.literal("job.v2"),
	job_id: V2IdSchema,
	project_id: V2IdSchema,
	revision: z.number().int().positive(),
	stage: z.enum(V2_STAGE_NAMES),
	state: z.enum(V2_JOB_STATES),
	attempt: z.number().int().positive(),
	idempotency_key: z.string().regex(/^[a-f0-9]{64}$/),
	input_hash: z.string().regex(/^[a-f0-9]{64}$/),
	progress: z.number().min(0).max(1),
	lease: z
		.object({ token: z.string().min(1), expires_at: z.string().datetime() })
		.optional(),
	error_code: z.string().optional(),
	warnings: z.array(z.string()).default([]),
	created_at: z.string().datetime(),
	updated_at: z.string().datetime(),
});

export const QcCheckSchema = z.object({
	check_id: V2IdSchema,
	severity: z.enum(["INFO", "WARN", "ERROR", "REVIEW"]),
	status: z.enum(["PASS", "WARN", "REVIEW_REQUIRED", "FAIL", "NOT_APPLICABLE"]),
	measured: z.unknown().optional(),
	limit: z.unknown().optional(),
	evidence: z
		.object({
			shot_id: V2IdSchema.optional(),
			cue_id: V2IdSchema.optional(),
			start_frame: V2FrameSchema.optional(),
			end_frame: V2FrameSchema.optional(),
			ref: z.string().optional(),
			confidence: z.number().min(0).max(1).optional(),
		})
		.default({}),
	suggested_fix: z.string().optional(),
});

export type QcCheck = z.infer<typeof QcCheckSchema>;

export const QcReportSchema = z.object({
	schema_version: z.literal("qc.v2"),
	target_artifact: z.string().min(1),
	checks: z.array(QcCheckSchema),
	overall_status: z.enum([
		"PASS",
		"WARN",
		"REVIEW_REQUIRED",
		"FAIL",
		"NOT_APPLICABLE",
	]),
	reviewed_by: z.string().optional(),
	overrides: z
		.array(z.object({ check_id: V2IdSchema, reason: z.string().min(1) }))
		.default([]),
	score: z.number().min(0).max(100).optional(),
	coverage: z.number().min(0).max(1).optional(),
});

export const ExportManifestSchema = z.object({
	schema_version: z.literal("export.v2"),
	output_id: V2IdSchema,
	project_id: V2IdSchema,
	revision: z.number().int().positive(),
	variant: z.enum(["16:9", "9:16", "preview"]),
	engine_version: z.string().min(1),
	artifact_ids: z.array(V2IdSchema),
	checksums: z.record(V2IdSchema, z.string().regex(/^[a-f0-9]{64}$/)),
	render_config: z.record(z.string(), z.unknown()),
	qc_ref: z.string().min(1),
	provenance: z.array(z.string()),
	created_at: z.string().datetime(),
});

export type StoryPackage = z.infer<typeof StoryPackageSchema>;
export type Alignment = z.infer<typeof AlignmentSchema>;
export type Timeline = z.infer<typeof TimelineSchema>;
export type TimelineShot = z.infer<typeof TimelineShotSchema>;
export type V2Job = z.infer<typeof V2JobSchema>;
export type QcReport = z.infer<typeof QcReportSchema>;
export type AssetManifest = z.infer<typeof AssetManifestSchema>;
export type ExportManifest = z.infer<typeof ExportManifestSchema>;

export type TimelineValidationIssue = {
	code:
		| "SHOT_GAP"
		| "SHOT_OVERLAP"
		| "SHOT_OUT_OF_BOUNDS"
		| "SHOT_EMPTY"
		| "DUPLICATE_ID"
		| "KEYFRAME_ORDER"
		| "KEYFRAME_START"
		| "KEYFRAME_END"
		| "AUDIO_CUE_INVALID"
		| "SUBTITLE_INVALID"
		| "UNKNOWN_REFERENCE";
	message: string;
};

const sortedUnique = (values: readonly string[]) =>
	new Set(values).size === values.length;

export function validateTimeline(
	timeline: Timeline,
	known?: { beatIds?: ReadonlySet<string>; assetIds?: ReadonlySet<string> },
): TimelineValidationIssue[] {
	const issues: TimelineValidationIssue[] = [];
	const shots = timeline.shots;
	if (!sortedUnique(shots.map((shot) => shot.shot_id)))
		issues.push({ code: "DUPLICATE_ID", message: "Shot IDs must be unique" });
	if (shots[0]?.start_frame !== 0)
		issues.push({
			code: "SHOT_GAP",
			message: "Timeline must start at frame 0",
		});
	for (const [index, shot] of shots.entries()) {
		if (shot.end_frame <= shot.start_frame)
			issues.push({
				code: "SHOT_EMPTY",
				message: `${shot.shot_id} has no duration`,
			});
		if (shot.end_frame > timeline.duration_frames)
			issues.push({
				code: "SHOT_OUT_OF_BOUNDS",
				message: `${shot.shot_id} exceeds duration`,
			});
		if (index > 0) {
			const previous = shots[index - 1];
			if (shot.start_frame < previous.end_frame)
				issues.push({
					code: "SHOT_OVERLAP",
					message: `${previous.shot_id} overlaps ${shot.shot_id}`,
				});
			if (shot.start_frame > previous.end_frame)
				issues.push({
					code: "SHOT_GAP",
					message: `${previous.shot_id} and ${shot.shot_id} have a gap`,
				});
		}
		const keyframes = shot.motion.keyframes;
		if (keyframes[0]?.t !== 0)
			issues.push({
				code: "KEYFRAME_START",
				message: `${shot.shot_id} motion must start at t=0`,
			});
		if (keyframes.length > 1 && keyframes.at(-1)?.t !== 1)
			issues.push({
				code: "KEYFRAME_END",
				message: `${shot.shot_id} motion must end at t=1`,
			});
		for (
			let keyframeIndex = 1;
			keyframeIndex < keyframes.length;
			keyframeIndex++
		) {
			if (keyframes[keyframeIndex].t <= keyframes[keyframeIndex - 1].t)
				issues.push({
					code: "KEYFRAME_ORDER",
					message: `${shot.shot_id} keyframes are not monotonic`,
				});
		}
		if (known?.beatIds && shot.beat_ids.some((id) => !known.beatIds?.has(id)))
			issues.push({
				code: "UNKNOWN_REFERENCE",
				message: `${shot.shot_id} references an unknown beat`,
			});
		if (known?.assetIds && !known.assetIds.has(shot.asset_id))
			issues.push({
				code: "UNKNOWN_REFERENCE",
				message: `${shot.shot_id} references an unknown asset`,
			});
	}
	const last = shots.at(-1);
	if (last && last.end_frame !== timeline.duration_frames)
		issues.push({
			code: "SHOT_GAP",
			message: "Timeline must end at duration_frames",
		});
	for (const cue of timeline.audio_cues) {
		if (
			cue.end_ms <= cue.start_ms ||
			cue.fade_in_ms + cue.fade_out_ms > cue.end_ms - cue.start_ms
		)
			issues.push({
				code: "AUDIO_CUE_INVALID",
				message: `${cue.cue_id} has invalid bounds or fades`,
			});
	}
	for (const [index, cue] of timeline.subtitles.entries()) {
		if (cue.end_ms <= cue.start_ms)
			issues.push({
				code: "SUBTITLE_INVALID",
				message: `${cue.cue_id} has invalid bounds`,
			});
		const previous = timeline.subtitles[index - 1];
		if (previous && cue.start_ms < previous.end_ms)
			issues.push({
				code: "SUBTITLE_INVALID",
				message: `${previous.cue_id} overlaps ${cue.cue_id}`,
			});
	}
	return issues;
}

export function assertValidTimeline(
	timeline: Timeline,
	known?: { beatIds?: ReadonlySet<string>; assetIds?: ReadonlySet<string> },
): Timeline {
	const issues = validateTimeline(timeline, known);
	if (issues.length > 0)
		throw new Error(
			`Invalid timeline: ${issues.map((issue) => issue.message).join("; ")}`,
		);
	return timeline;
}
