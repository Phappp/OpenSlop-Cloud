import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { buildProductionPlan } from "@/lib/vastai/production-pipeline";
import { VASTAI_OPERATION_MODES } from "@/lib/vastai/types";

const CharacterSchema = z.object({
	characterId: z.string().min(1),
	name: z.string().min(1),
	visualIdentity: z.string().min(1),
	outfit: z.string().min(1),
	accessories: z.array(z.string()).default([]),
	styleReferenceAssetIds: z.array(z.string()).default([]),
	characterSheetAssetIds: z.array(z.string()).default([]),
	expressionReferenceAssetIds: z.array(z.string()).default([]),
	poseReferenceAssetIds: z.array(z.string()).default([]),
});

const EnvironmentSchema = z.object({
	environmentId: z.string().min(1),
	description: z.string().min(1),
	backgroundReferenceAssetIds: z.array(z.string()).default([]),
	continuityNotes: z.array(z.string()).default([]),
});

const SceneSchema = z.object({
	sceneId: z.string().min(1),
	prompt: z.string().min(1),
	characterIds: z.array(z.string()).default([]),
	environmentId: z.string().optional(),
	shotType: z.string().optional(),
	visualIntent: z.string().min(1),
	assetsReused: z.array(z.string()).default([]),
	referenceAssetIds: z.array(z.string()).max(3).optional(),
});

const ProductionSchema = z.object({
	projectId: z.string().uuid(),
	script: z.string().min(1),
	scenes: z.array(SceneSchema).min(1).max(10_000),
	characters: z.array(CharacterSchema).default([]),
	environments: z.array(EnvironmentSchema).default([]),
	mode: z.enum(VASTAI_OPERATION_MODES).default("ephemeral"),
	observedPeakGpuMiB: z.number().int().positive().max(12_288).optional(),
	checkpoint: z
		.object({
			version: z.literal("vastai-checkpoint.v2.1"),
			projectId: z.string().uuid(),
			jobs: z
				.array(
					z.object({
						jobId: z.string().length(64),
						projectId: z.string().uuid(),
						sceneId: z.string().min(1),
						status: z.enum([
							"queued",
							"running",
							"succeeded",
							"failed",
							"review-required",
						]),
						attempt: z.number().int().nonnegative(),
						error: z.string().optional(),
						outputSha256: z.string().length(64).optional(),
						downloadVerified: z.boolean().optional(),
					}),
				)
				.default([]),
		})
		.optional(),
});

/** Builds the real production hand-off used by image generation; it never rents without a separate confirmation-gated action. */
export const POST = createSessionRouteHandler({
	schema: ProductionSchema,
	label: "Vast.ai production pipeline plan",
	handle: async ({ input }) =>
		NextResponse.json({
			plan: buildProductionPlan(input),
			provider: "vastai",
			message: "Plan created. GPU rental remains confirmation-gated.",
		}),
});
