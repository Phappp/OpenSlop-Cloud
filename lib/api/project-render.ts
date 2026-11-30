import { createServiceClient } from "@/lib/supabase/service";
import { isScene } from "@/lib/canvas/scenes";
import { deserializeWithScenes } from "@/lib/project/serialize";
import {
	SAVED_PROJECT_COLUMNS,
	parseSavedProject,
} from "@/lib/project/saved-project";
import { EMPTY_SNAPSHOT } from "@/lib/generation/snapshots";
import { buildRenderLayout } from "@/lib/render/scene-builder";
import { resolveElements } from "@/lib/render/resolve";
import type { RenderLayout } from "@/lib/render/types";

/**
 * Loads only the saved document owned by the job's authenticated user and
 * derives the same layout used by the editor's timeline.
 */
export async function loadProjectRenderLayout(
	userId: string,
	projectId: string,
): Promise<RenderLayout> {
	const supabase = createServiceClient();
	const { data, error } = await supabase
		.from("projects")
		.select(SAVED_PROJECT_COLUMNS)
		.eq("id", projectId)
		.eq("user_id", userId)
		.maybeSingle();
	if (error)
		throw new Error(`Failed to load project for render: ${error.message}`);
	if (!data) throw new Error("Project render scope is not owned by this user");

	const saved = parseSavedProject(data);
	const nodes = deserializeWithScenes(
		saved.script,
		saved.store.models,
		(index) => `scene-${index + 1}`,
	);
	const resolved = resolveElements(
		nodes.filter(isScene),
		(elementId) => saved.generation[elementId] ?? EMPTY_SNAPSHOT,
	);
	return buildRenderLayout(resolved, saved.store.videoSettings);
}
