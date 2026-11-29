import { z } from "zod";
import { JOB_STATUSES } from "@/lib/gateway/base";
import { connectorModelsSchema } from "@/lib/connectors/models";
import { UploadKindSchema } from "@/lib/upload/upload-files";
import { ScriptSettingsSchema } from "@/lib/project/types";
import { VideoSettingsSchema } from "@/lib/project/video-settings";

/** Maximum serialized context sent to a local Codex text turn. */
export const MAX_PROJECT_CONTEXT_BYTES = 32 * 1024;

const MAX_SCENE_TEXT = 4_000;
const MAX_ELEMENT_TEXT = 2_000;
const MAX_ERROR_TEXT = 1_000;

export const ProjectContextInputSchema = z.object({}).strict();

const ProjectElementSchema = z
	.object({
		id: z.string().min(1).max(128),
		type: z.string().min(1).max(64),
		text: z.string().max(MAX_ELEMENT_TEXT),
	})
	.strict();

const ProjectSceneSchema = z
	.object({
		id: z.string().min(1).max(128),
		index: z.number().int().positive(),
		description: z.string().max(MAX_SCENE_TEXT),
		narration: z.string().max(MAX_SCENE_TEXT),
		imagePrompts: z
			.array(
				z
					.object({
						elementId: z.string().min(1).max(128),
						prompt: z.string().max(MAX_SCENE_TEXT),
					})
					.strict(),
			)
			.max(100),
		elements: z.array(ProjectElementSchema).max(200),
	})
	.strict();

const ProjectMediaSchema = z
	.object({
		name: z.string().min(1).max(256),
		kind: UploadKindSchema,
		createdAt: z.string().max(128).nullable(),
		uploaded: z.boolean(),
		hasAsset: z.boolean(),
	})
	.strict();

const ProjectGenerationSchema = z
	.object({
		elementId: z.string().min(1).max(128),
		status: z.enum([
			"idle",
			"queued",
			"generating",
			"generated",
			"stale",
			"failed",
			"uploaded",
		]),
		connectorType: z.string().max(64).nullable(),
		resultAvailable: z.boolean(),
		error: z.string().max(MAX_ERROR_TEXT).nullable(),
	})
	.strict();

export const ProjectJobSummarySchema = z
	.object({
		id: z.guid(),
		connectorType: z.string().max(64),
		status: z.enum(JOB_STATUSES),
		resultAvailable: z.boolean(),
		error: z.string().max(MAX_ERROR_TEXT).nullable(),
		createdAt: z.string().max(128),
		updatedAt: z.string().max(128),
	})
	.strict();

const TruncationSchema = z
	.object({
		truncated: z.boolean(),
		omittedScenes: z.number().int().nonnegative(),
		omittedMedia: z.number().int().nonnegative(),
		omittedGeneration: z.number().int().nonnegative(),
		omittedJobs: z.number().int().nonnegative(),
		serializedBytes: z.number().int().nonnegative(),
		budgetBytes: z.number().int().positive(),
	})
	.strict();

export const ProjectContextSchema = z
	.object({
		projectId: z.guid(),
		title: z.string().max(256),
		sceneCount: z.number().int().nonnegative(),
		settings: z
			.object({
				script: ScriptSettingsSchema,
				video: VideoSettingsSchema,
			})
			.strict(),
		modelReferences: connectorModelsSchema,
		scenes: z.array(ProjectSceneSchema).max(100),
		media: z.array(ProjectMediaSchema).max(200),
		generation: z.array(ProjectGenerationSchema).max(500),
		jobs: z.array(ProjectJobSummarySchema).max(200),
		truncation: TruncationSchema,
	})
	.strict();

export type ProjectContext = z.infer<typeof ProjectContextSchema>;
export type ProjectJobSummary = z.infer<typeof ProjectJobSummarySchema>;

const URL_PATTERN = /\b(?:https?|file):\/\/[^\s<>"]+/gi;
const WINDOWS_PATH_PATTERN = /\b[A-Za-z]:\\[^\s<>"']+/g;
const UNIX_PATH_PATTERN = /\/(?:Users|home|tmp|var|etc)\/[^\s<>"']+/gi;
const SECRET_PATTERN =
	/\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|cookie|password|secret)\s*[:=]\s*[^\s,;}]+/gi;
const JWT_PATTERN =
	/\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g;

/** Project text is data, so redact common secret/URL/path forms before transport. */
export function sanitizeProjectText(value: string): string {
	return value
		.replace(URL_PATTERN, "[REDACTED_URL]")
		.replace(WINDOWS_PATH_PATTERN, "[REDACTED_PATH]")
		.replace(UNIX_PATH_PATTERN, "[REDACTED_PATH]")
		.replace(SECRET_PATTERN, "[REDACTED_SECRET]")
		.replace(JWT_PATTERN, "[REDACTED_TOKEN]");
}

const serializedBytes = (context: ProjectContext): number =>
	Buffer.byteLength(JSON.stringify(context), "utf8");

const shorten = (value: string, length: number): string =>
	value.length <= length
		? value
		: `${value.slice(0, Math.max(0, length - 1))}…`;

function reduceContext(context: ProjectContext): ProjectContext {
	const next: ProjectContext = {
		...context,
		title: shorten(
			context.title,
			Math.max(32, Math.floor(context.title.length * 0.75)),
		),
		scenes: context.scenes.map((scene) => ({
			...scene,
			description: shorten(
				scene.description,
				Math.max(64, Math.floor(scene.description.length * 0.75)),
			),
			narration: shorten(
				scene.narration,
				Math.max(64, Math.floor(scene.narration.length * 0.75)),
			),
			imagePrompts: scene.imagePrompts.map((prompt) => ({
				...prompt,
				prompt: shorten(
					prompt.prompt,
					Math.max(64, Math.floor(prompt.prompt.length * 0.75)),
				),
			})),
			elements: scene.elements.map((element) => ({
				...element,
				text: shorten(
					element.text,
					Math.max(32, Math.floor(element.text.length * 0.75)),
				),
			})),
		})),
		truncation: { ...context.truncation, truncated: true },
	};

	if (next.scenes.length > 1) {
		next.scenes = next.scenes.slice(0, -1);
		next.sceneCount = Math.min(next.sceneCount, next.scenes.length);
		next.truncation.omittedScenes += 1;
	} else if (next.media.length > 0) {
		next.media = next.media.slice(0, -1);
		next.truncation.omittedMedia += 1;
	} else if (next.generation.length > 0) {
		next.generation = next.generation.slice(0, -1);
		next.truncation.omittedGeneration += 1;
	} else if (next.jobs.length > 0) {
		next.jobs = next.jobs.slice(0, -1);
		next.truncation.omittedJobs += 1;
	}

	return ProjectContextSchema.parse(next);
}

/** Fit a validated context to one overall serialized budget, not only field caps. */
export function fitProjectContextToBudget(
	context: ProjectContext,
): ProjectContext {
	let current = ProjectContextSchema.parse({
		...context,
		truncation: {
			...context.truncation,
			serializedBytes: 0,
			budgetBytes: MAX_PROJECT_CONTEXT_BYTES,
		},
	});

	for (let attempt = 0; attempt < 256; attempt++) {
		const bytes = serializedBytes(current);
		const candidate = ProjectContextSchema.parse({
			...current,
			truncation: {
				...current.truncation,
				serializedBytes: bytes,
				budgetBytes: MAX_PROJECT_CONTEXT_BYTES,
			},
		});
		if (serializedBytes(candidate) <= MAX_PROJECT_CONTEXT_BYTES)
			return candidate;
		current = reduceContext(current);
	}

	throw new Error("Project context exceeds the serialized size budget");
}
