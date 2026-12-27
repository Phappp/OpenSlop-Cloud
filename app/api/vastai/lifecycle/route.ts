import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { VastAiCli } from "@/lib/vastai/cli";
import { assertAutoDestroySafe } from "@/lib/vastai/lifecycle-modes";
import { findManagedInstance } from "@/lib/vastai/lifecycle";

const LifecycleSchema = z
	.object({
		instanceId: z.number().int().positive(),
		mode: z.enum(["persistent", "stop", "ephemeral"]),
		confirm: z.literal(true),
		pendingJobs: z.number().int().nonnegative().optional(),
		downloadsVerified: z.boolean().optional(),
		checksumsValid: z.boolean().optional(),
	})
	.superRefine((input, ctx) => {
		if (input.mode !== "ephemeral") return;
		if (input.pendingJobs !== 0)
			ctx.addIssue({
				code: "custom",
				path: ["pendingJobs"],
				message: "Ephemeral cleanup requires pendingJobs=0.",
			});
		if (input.downloadsVerified !== true)
			ctx.addIssue({
				code: "custom",
				path: ["downloadsVerified"],
				message: "All downloads must be verified before destroy.",
			});
		if (input.checksumsValid !== true)
			ctx.addIssue({
				code: "custom",
				path: ["checksumsValid"],
				message: "All downloaded checksums must be valid before destroy.",
			});
	});

export const POST = createSessionRouteHandler({
	schema: LifecycleSchema,
	label: "Vast.ai lifecycle",
	handle: async ({ input }) => {
		const cli = new VastAiCli();
		const managedInstance = findManagedInstance(
			await cli.showInstances(),
			input.instanceId,
		);
		if (!managedInstance) {
			return NextResponse.json(
				{
					error: "The instance is not owned by the OpenSlop lifecycle manager.",
				},
				{ status: 403 },
			);
		}
		if (input.mode === "ephemeral") {
			assertAutoDestroySafe({
				mode: input.mode,
				jobs: Array.from({ length: input.pendingJobs ?? 0 }, (_, index) => ({
					jobId: `pending-${index}`,
					projectId: "lifecycle",
					sceneId: "lifecycle",
					prompt: "pending",
					referenceAssetIds: [],
					status: "queued" as const,
					attempt: 0,
					maxAttempts: 1,
				})),
				downloadsVerified: input.downloadsVerified === true,
				checksumsValid: input.checksumsValid === true,
			});
			const result = await cli.destroyInstance(input.instanceId);
			return NextResponse.json({ mode: input.mode, action: "destroy", result });
		}
		const result =
			input.mode === "persistent"
				? await cli.startInstance(input.instanceId)
				: await cli.stopInstance(input.instanceId);
		return NextResponse.json({
			mode: input.mode,
			action: input.mode === "persistent" ? "start" : "stop",
			result,
		});
	},
});
