import { NextResponse } from "next/server";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { AssetBundle } from "@/lib/api/asset-bundle";
import { failIfExpired } from "@/lib/api/job-deadline";
import { getJob } from "@/lib/api/jobs";
import { notFound } from "@/lib/api/response";
import { RenderHandle, type RenderProgress } from "@/lib/render/render-api";

export const POST = createSessionRouteHandler({
	schema: RenderHandle,
	label: "render/progress",
	handle: async ({ user, input }) => {
		const found = await getJob(input.renderId, user.id);
		if (!found || found.connector_type !== "render") return notFound();
		const job = await failIfExpired(found);
		if (job.status === "failed")
			return NextResponse.json<RenderProgress>({
				type: "error",
				message: job.error ?? "Render failed",
			});
		if (job.status !== "completed")
			return NextResponse.json<RenderProgress>({
				type: "progress",
				progress: Math.max(0, Math.min(1, Number(job.metadata.progress ?? 0))),
			});
		if (!job.result) {
			return NextResponse.json(
				{ error: "Render completed without an asset" },
				{ status: 500 },
			);
		}
		const size = Number(job.result.metadata?.bytes);
		if (!Number.isFinite(size) || size <= 0) {
			return NextResponse.json(
				{ error: "Render completed without a valid asset size" },
				{ status: 500 },
			);
		}
		return NextResponse.json<RenderProgress>({
			type: "done",
			url: AssetBundle.fromResponse(job.result).resolve("video"),
			size,
			durationSec: Number(job.result.metadata?.durationSec) || undefined,
		});
	},
});
