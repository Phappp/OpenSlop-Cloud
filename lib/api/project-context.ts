import { getElementBodyText } from "@/lib/canvas/osml-serializer";
import { isSpeech } from "@/lib/canvas/guards";
import { isScene } from "@/lib/canvas/scenes";
import { deserializeWithScenes } from "@/lib/project/serialize";
import {
	SAVED_PROJECT_COLUMNS,
	parseSavedProject,
} from "@/lib/project/saved-project";
import { createClient } from "@/lib/supabase/server";
import { rowId } from "./request-schema-fields";
import { ownsProject } from "./projects";
import { listProjectJobSummaries } from "./project-jobs";
import {
	MAX_PROJECT_CONTEXT_BYTES,
	fitProjectContextToBudget,
	ProjectContextSchema,
	sanitizeProjectText,
	type ProjectContext,
} from "@/lib/codex/project-context-schema";

export class ProjectContextNotFoundError extends Error {
	constructor() {
		super("Project not found");
		this.name = "ProjectContextNotFoundError";
	}
}

const boundedText = (value: string, length = 4_000): string =>
	sanitizeProjectText(value).slice(0, length);

function stateFor(snapshot: {
	status: "idle" | "queued" | "generating";
	result: { uploaded?: boolean } | null;
	error: string | null;
}):
	| "idle"
	| "queued"
	| "generating"
	| "generated"
	| "stale"
	| "failed"
	| "uploaded" {
	if (snapshot.status !== "idle") return snapshot.status;
	if (snapshot.error) return "failed";
	if (!snapshot.result) return "idle";
	return snapshot.result.uploaded ? "uploaded" : "generated";
}

/** Read one owner-checked saved project and return only the approved context projection. */
export async function readProjectContext(
	projectId: string,
	userId: string,
): Promise<ProjectContext> {
	if (!rowId.safeParse(projectId).success || !(await ownsProject(projectId)))
		throw new ProjectContextNotFoundError();

	const supabase = await createClient();
	const { data, error } = await supabase
		.from("projects")
		.select(SAVED_PROJECT_COLUMNS)
		.eq("id", projectId)
		.maybeSingle();
	if (error)
		throw new Error(`Failed to load project context: ${error.message}`);
	if (!data) throw new ProjectContextNotFoundError();

	const saved = parseSavedProject(data);
	const nodes = deserializeWithScenes(
		saved.script,
		saved.store.models,
		(index) => `scene-${index + 1}`,
	);
	const scenes = nodes.filter(isScene).map((scene, index) => {
		const narration = scene.children
			.filter(isSpeech)
			.map((element) => getElementBodyText(element).trim())
			.filter(Boolean)
			.join("\n");
		const visualText = scene.children
			.filter((element) => !isSpeech(element))
			.map((element) => getElementBodyText(element).trim())
			.filter(Boolean)
			.join("\n");

		return {
			id: scene.id,
			index: index + 1,
			description: boundedText(visualText),
			narration: boundedText(narration),
			imagePrompts: scene.children
				.filter((element) => element.type === "image")
				.map((element) => ({
					elementId: element.id,
					prompt: boundedText(getElementBodyText(element)),
				})),
			elements: scene.children.map((element) => ({
				id: element.id,
				type: element.type,
				text: boundedText(getElementBodyText(element), 2_000),
			})),
		};
	});

	const generation = Object.entries(saved.generation).map(
		([elementId, snapshot]) => ({
			elementId,
			status: stateFor(snapshot),
			connectorType: snapshot.connectorType,
			resultAvailable: snapshot.result !== null,
			error: snapshot.error ? boundedText(snapshot.error, 1_000) : null,
		}),
	);
	const jobs = await listProjectJobSummaries(userId, projectId);

	return fitProjectContextToBudget(
		ProjectContextSchema.parse({
			projectId,
			title: boundedText(saved.store.title, 256),
			sceneCount: scenes.length,
			settings: {
				script: saved.store.scriptSettings,
				video: saved.store.videoSettings,
			},
			modelReferences: saved.store.models,
			scenes,
			media: saved.store.media.map((item) => ({
				name: boundedText(item.name, 256),
				kind: item.kind,
				createdAt: item.createdAt ?? null,
				uploaded: item.uploaded === true,
				hasAsset: Boolean(item.url),
			})),
			generation,
			jobs,
			truncation: {
				truncated: false,
				omittedScenes: 0,
				omittedMedia: 0,
				omittedGeneration: 0,
				omittedJobs: 0,
				serializedBytes: 0,
				budgetBytes: MAX_PROJECT_CONTEXT_BYTES,
			},
		}),
	);
}
