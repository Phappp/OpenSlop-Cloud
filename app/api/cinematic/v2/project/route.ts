import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { withOwnedProject } from "@/lib/api/with-owned-project";
import {
	SAVED_PROJECT_COLUMNS,
	parseSavedProject,
} from "@/lib/project/saved-project";
import { createServiceClient } from "@/lib/supabase/service";
import { adaptLegacyProjectToV2 } from "@/lib/cinematic-v2/project-adapter";

const ProjectAdapterRequestSchema = z.object({
	projectId: z.string().uuid(),
	revision: z.number().int().positive(),
	locale: z.string().min(2).max(35),
	approvedAssetIds: z.array(z.string().min(1).max(128)).max(512).default([]),
});

export const POST = createSessionRouteHandler({
	schema: ProjectAdapterRequestSchema,
	label: "cinematic-v2-project-adapter",
	handle: withOwnedProject(async ({ user, input }) => {
		const { data, error } = await createServiceClient()
			.from("projects")
			.select(SAVED_PROJECT_COLUMNS)
			.eq("id", input.projectId)
			.eq("user_id", user.id)
			.maybeSingle();
		if (error)
			throw new Error(
				`Failed to load project for V2 planning: ${error.message}`,
			);
		if (!data) throw new Error("Project was not found for V2 planning");
		const saved = parseSavedProject(data);
		const adapted = adaptLegacyProjectToV2({
			projectId: input.projectId,
			revision: input.revision,
			locale: input.locale,
			script: saved.script,
			store: saved.store,
			generation: saved.generation,
			approvedAssetIds: new Set(input.approvedAssetIds),
		});
		return NextResponse.json(adapted);
	}),
});
