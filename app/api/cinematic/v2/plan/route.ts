import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import {
	AlignmentSchema,
	StoryPackageSchema,
	TimelineShotSchema,
	V2CanvasSchema,
	V2FpsSchema,
} from "@/lib/cinematic-v2/contracts";
import {
	planSmartTimeline,
	VisualCandidateSchema,
} from "@/lib/cinematic-v2/timeline-planner";

const PlanRequestSchema = z.object({
	projectId: z.string().min(1).max(128),
	revision: z.number().int().positive(),
	locale: z.string().min(2).max(35),
	voiceAssetId: z.string().min(1).max(128),
	story: StoryPackageSchema,
	alignment: AlignmentSchema,
	assets: z.array(VisualCandidateSchema).min(1).max(512),
	fps: V2FpsSchema.optional(),
	canvas: V2CanvasSchema.optional(),
	profile: z
		.enum(["cpu-lite", "balanced", "cinematic-high", "preview"])
		.optional(),
	targetAverageShotSeconds: z.number().positive().max(60).optional(),
	intentionalTailSeconds: z.number().min(0).max(5).optional(),
	lockedShots: z.array(TimelineShotSchema).max(512).optional(),
});

export const POST = createSessionRouteHandler({
	schema: PlanRequestSchema,
	label: "cinematic-v2-plan",
	handle: async ({ input }) =>
		NextResponse.json(
			planSmartTimeline({
				...input,
				profile: input.profile ?? "balanced",
			}),
		),
});
