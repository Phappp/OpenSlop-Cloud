import { z } from "zod";
import { rowId } from "@/lib/api/request-schema-fields";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { notFound } from "@/lib/api/response";
import { withOwnedProject } from "@/lib/api/with-owned-project";
import {
	ProjectContextNotFoundError,
	readProjectContext,
} from "@/lib/api/project-context";
import { createSSEStreamResponse } from "@/lib/api/sse";
import { streamCodexContextTurn } from "@/lib/codex/app-server";

const ProjectContextRequestSchema = z
	.object({
		projectId: rowId,
		prompt: z.string().trim().min(1).max(4_000),
	})
	.strict();

export const POST = createSessionRouteHandler({
	schema: ProjectContextRequestSchema,
	label: "Codex project context",
	handle: withOwnedProject(async ({ user, input, request }) => {
		try {
			const context = await readProjectContext(input.projectId, user.id);
			return createSSEStreamResponse(
				streamCodexContextTurn({
					cwd: process.cwd(),
					prompt: input.prompt,
					context,
					signal: request.signal,
				}),
				"Codex project context",
			);
		} catch (error) {
			if (error instanceof ProjectContextNotFoundError) return notFound();
			throw error;
		}
	}),
});
