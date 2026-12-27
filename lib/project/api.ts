import isEqual from "lodash/isEqual";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";
import { selectColumns } from "@/lib/supabase/select-columns";
import type { ProjectMeta } from "./project-document";
import type { SavedProject } from "./saved-project";

export const ProjectRowSchema = z.object({
	id: z.string(),
	name: z.string(),
	thumbnail_url: z.string().nullable(),
	updated_at: z.string(),
});

export type ProjectRow = z.infer<typeof ProjectRowSchema>;

export const PROJECT_ROW_COLUMNS = selectColumns(ProjectRowSchema);

export type SaveProjectInput = SavedProject & ProjectMeta;

export async function createProject(): Promise<ProjectRow> {
	const supabase = await createClient();
	const {
		data: { user },
	} = await supabase.auth.getUser();
	if (!user) throw new Error("Not authenticated");
	const { data, error } = await supabase
		.from("projects")
		.insert({ user_id: user.id })
		.select(PROJECT_ROW_COLUMNS)
		.single();
	if (error) throw error;
	return ProjectRowSchema.parse(data);
}

export async function deleteProject(id: string): Promise<void> {
	const supabase = await createClient();
	const { error } = await supabase.from("projects").delete().eq("id", id);
	if (error) throw error;
}

type Results = SavedProject["generation"];
export function mergeResults(
	previous: Results,
	local: Results,
	remote: Results,
) {
	const merged = { ...remote };
	for (const key of new Set([
		...Object.keys(previous),
		...Object.keys(local),
	])) {
		if (isEqual(previous[key], local[key])) continue;
		if (!local[key]) delete merged[key];
		else merged[key] = local[key];
	}
	return merged;
}
export async function saveProject(
	id: string,
	input: SaveProjectInput,
	previous: Results,
): Promise<void> {
	const supabase = await createClient();
	// A worker can publish audio between the read and write. Retry against the newer row.
	for (let attempt = 0; attempt < 3; attempt++) {
		const { data: row, error: readError } = await supabase
			.from("projects")
			.select("updated_at,generation")
			.eq("id", id)
			.single();
		if (readError) throw readError;
		const generation = mergeResults(
			previous,
			input.generation,
			row.generation ?? {},
		);
		const { data, error } = await supabase
			.from("projects")
			.update({ ...input, generation })
			.eq("id", id)
			.eq("updated_at", row.updated_at)
			.select("id");
		if (error) throw error;
		if (data?.length) return;
	}
	throw new Error("Project changed during save. Please retry.");
}
