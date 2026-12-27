import {
	requireCloneRequest,
	voicePolicy,
} from "@/lib/connectors/voice/clone-policy";
import { voiceCloneProfileAvailable } from "@/lib/cinematic-v2/voice-clone-profile";
import { randomUUID } from "node:crypto";
import omit from "lodash/omit";
import { NextResponse } from "next/server";
import { z } from "zod";
import type {
	ModelRef,
	VoicePreviewResponse,
	VoiceSearchResponse,
} from "@/lib/connectors/types";
import { voiceSearchParamsSchema } from "@/lib/project/types";
import { voicePreview } from "@/lib/providers/tts/voice-preview";
import { withOwnedProject } from "./with-owned-project";
import { requiredVoiceId, rowId } from "./request-schema-fields";
import type { RouteFamily } from "./route-families";
import { createSessionQueryRouteHandler } from "./route-handler";

export const createVoiceSearchHandler = <TPicked extends ModelRef>(
	family: RouteFamily<TPicked>,
) =>
	createSessionQueryRouteHandler({
		schema: voiceSearchParamsSchema.and(family.model("tts")),
		label: "Voice search",
		handle: async ({ user, input }) => {
			if (
				input.provider !== voicePolicy.provider ||
				input.model !== voicePolicy.model
			)
				return NextResponse.json({ voices: [] });
			const tts = await family.providerFor(user.id, "tts", input);
			const voices = await tts.search(omit(input, "provider", "model"));
			return NextResponse.json<VoiceSearchResponse>({ voices });
		},
	});

const previewParamsSchema = z.object({
	voiceId: requiredVoiceId,
	projectId: rowId,
});

export const createVoicePreviewHandler = <TPicked extends ModelRef>(
	family: RouteFamily<TPicked>,
) =>
	createSessionQueryRouteHandler({
		schema: previewParamsSchema.and(family.model("tts")),
		label: "Voice preview",
		handle: withOwnedProject(async ({ user, input }) => {
			if (!voiceCloneProfileAvailable(requireCloneRequest(input)))
				return NextResponse.json(
					{ error: "Giọng clone không khả dụng" },
					{ status: 400 },
				);
			const { projectId: _projectId, ...voiceRequest } = input;
			const tts = await family.providerFor(user.id, "tts", input, {
				jobId: `voice-preview-${randomUUID()}`,
				userId: user.id,
				projectId: input.projectId,
			});
			return NextResponse.json<VoicePreviewResponse>(
				{ preview: await voicePreview(tts, voiceRequest) },
				{ headers: { "Cache-Control": "private, max-age=3600" } },
			);
		}),
	});
