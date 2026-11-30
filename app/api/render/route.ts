import { NextResponse } from "next/server";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { errorMessage } from "@/lib/errors";
import { createJob, updateJob } from "@/lib/api/jobs";
import { enqueueJob } from "@/lib/api/job-queue";
import { withOwnedProject } from "@/lib/api/with-owned-project";
import {
	RENDER_JOB_BUCKET,
	RenderRequest,
	type RenderHandle,
} from "@/lib/render/render-api";

export const POST = createSessionRouteHandler({
	schema: RenderRequest,
	label: "render",
	handle: withOwnedProject(async ({ user, input }) => {
		const { id } = await createJob({
			userId: user.id,
			projectId: input.projectId,
			connectorType: "render",
			request: input,
		});
		try {
			await enqueueJob(id);
		} catch (error) {
			await updateJob(id, {
				status: "failed",
				error: `Failed to queue render job: ${errorMessage(error)}`,
			});
			throw error;
		}
		return NextResponse.json<RenderHandle>({
			renderId: id,
			bucketName: RENDER_JOB_BUCKET,
		});
	}),
});
