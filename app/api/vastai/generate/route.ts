import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { withSession } from "@/lib/api/with-auth";
import { ComfyUiClient } from "@/lib/vastai/comfyui";
import { ComfyWrapperClient } from "@/lib/vastai/comfy-wrapper";

export const runtime = "nodejs";

const referenceSchema = z.object({
	nodeId: z.string().min(1),
	inputName: z.string().min(1).default("image"),
	filename: z
		.string()
		.regex(/^[a-zA-Z0-9._-]+\.(png|jpe?g|webp)$/i)
		.default("reference.png"),
	dataUri: z
		.string()
		.regex(/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i),
});

const generateSchema = z.object({
	workflow: z.record(z.string(), z.unknown()),
	references: z.array(referenceSchema).max(3).default([]),
	requestId: z.string().uuid().optional(),
	returnOutputsAsBase64: z.boolean().default(false),
});

type WorkflowNode = { inputs?: Record<string, unknown> };

function decodeImage(dataUri: string): { blob: Blob; mimeType: string } {
	const match =
		/^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-z0-9+/=]+)$/i.exec(
			dataUri,
		);
	if (!match)
		throw new Error("Reference image must be a PNG, JPEG or WebP data URI.");
	return {
		blob: new Blob([Buffer.from(match[2], "base64")], { type: match[1] }),
		mimeType: match[1],
	};
}

export async function GET() {
	return withSession("Vast.ai ComfyUI health", async () => {
		try {
			const health = await new ComfyWrapperClient().health();
			return NextResponse.json({ configured: true, health });
		} catch (error) {
			return NextResponse.json(
				{
					configured: Boolean(
						process.env.VASTAI_COMFYUI_WRAPPER_URL ||
						process.env.VASTAI_COMFYUI_BASE_URL,
					),
					error:
						error instanceof Error
							? error.message
							: "Cloud health check failed",
				},
				{ status: 503 },
			);
		}
	});
}

export const POST = createSessionRouteHandler({
	schema: generateSchema,
	label: "Vast.ai ComfyUI generation",
	handle: async ({ input }) => {
		const comfyBaseUrl = process.env.VASTAI_COMFYUI_BASE_URL?.trim();
		if (!comfyBaseUrl) {
			return NextResponse.json(
				{ error: "Vast.ai ComfyUI base URL is not configured on the server." },
				{ status: 503 },
			);
		}
		const workflow = structuredClone(input.workflow) as Record<
			string,
			WorkflowNode
		>;
		const comfy = new ComfyUiClient(comfyBaseUrl);

		for (const [index, reference] of input.references.entries()) {
			const node = workflow[reference.nodeId];
			if (!node || !node.inputs) {
				return NextResponse.json(
					{
						error: `Workflow node ${reference.nodeId} was not found or has no inputs.`,
					},
					{ status: 400 },
				);
			}
			const { blob } = decodeImage(reference.dataUri);
			const uploaded = (await comfy.uploadImage(blob, reference.filename, {
				overwrite: true,
			})) as { name?: string; filename?: string };
			const uploadedName = uploaded.name ?? uploaded.filename;
			if (!uploadedName)
				throw new Error(
					`ComfyUI did not return a filename for reference ${index + 1}.`,
				);
			node.inputs[reference.inputName] = uploadedName;
		}

		const result = await new ComfyWrapperClient().generateSync(workflow, {
			requestId: input.requestId,
			returnOutputsAsBase64: input.returnOutputsAsBase64,
		});
		return NextResponse.json(result);
	},
});
