import { z } from "zod";
import { JOB_CONNECTOR_TYPES } from "./jobs";
import { JOB_STATUSES } from "@/lib/gateway/base";
import { selectColumns } from "@/lib/supabase/select-columns";
import { createClient } from "@/lib/supabase/server";
import {
	ProjectJobSummarySchema,
	sanitizeProjectText,
	type ProjectJobSummary,
} from "@/lib/codex/project-context-schema";

const ProjectJobRowSchema = z
	.object({
		id: z.guid(),
		connector_type: z.enum(JOB_CONNECTOR_TYPES),
		status: z.enum(JOB_STATUSES),
		result: z.unknown().nullable(),
		error: z.string().nullable(),
		created_at: z.string(),
		updated_at: z.string(),
	})
	.strict();

const PROJECT_JOB_COLUMNS = selectColumns(ProjectJobRowSchema);

/** Read safe job metadata for the one authenticated owner and one project. */
export async function listProjectJobSummaries(
	userId: string,
	projectId: string,
): Promise<ProjectJobSummary[]> {
	const supabase = await createClient();
	const { data, error } = await supabase
		.from("jobs")
		.select(PROJECT_JOB_COLUMNS)
		.eq("user_id", userId)
		.eq("project_id", projectId)
		.in("connector_type", JOB_CONNECTOR_TYPES)
		.order("created_at", { ascending: false });
	if (error) throw new Error(`Failed to load project jobs: ${error.message}`);

	return z
		.array(ProjectJobRowSchema)
		.parse(data ?? [])
		.map((row) =>
			ProjectJobSummarySchema.parse({
				id: row.id,
				connectorType: row.connector_type,
				status: row.status,
				resultAvailable: row.result !== null,
				error: row.error
					? sanitizeProjectText(row.error).slice(0, 1_000)
					: null,
				createdAt: row.created_at,
				updatedAt: row.updated_at,
			}),
		);
}
