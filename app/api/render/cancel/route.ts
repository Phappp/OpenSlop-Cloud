import { NextResponse } from "next/server";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { notFound } from "@/lib/api/response";
import { cancelRenderJob } from "@/lib/api/render-job";
import { RenderHandle } from "@/lib/render/render-api";

export const POST = createSessionRouteHandler({
	schema: RenderHandle,
	label: "render/cancel",
	handle: async ({ user, input }) => {
		const cancelled = await cancelRenderJob(input.renderId, user.id);
		if (!cancelled) return notFound();
		return NextResponse.json({ status: "cancelled" });
	},
});
