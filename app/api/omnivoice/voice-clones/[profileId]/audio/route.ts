import { readFile } from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { notFound } from "@/lib/api/response";
import { withSession } from "@/lib/api/with-auth";
import { isLocalMode } from "@/lib/local-mode";
import {
	VoiceCloneAudioKindSchema,
	VoiceCloneProfileIdSchema,
	voiceCloneAudioCandidates,
} from "@/lib/cinematic-v2/voice-clone-profile";

const paramsSchema = z.object({ profileId: VoiceCloneProfileIdSchema });

export async function GET(
	request: NextRequest,
	context: { params: Promise<unknown> },
) {
	return withSession("OmniVoice clone audio", async () => {
		if (!isLocalMode()) return notFound();

		const params = paramsSchema.safeParse(await context.params);
		const kind = VoiceCloneAudioKindSchema.safeParse(
			request.nextUrl.searchParams.get("kind") ?? "reference",
		);
		if (!params.success || !kind.success) return notFound();

		for (const candidate of voiceCloneAudioCandidates(
			params.data.profileId,
			kind.data,
		)) {
			try {
				const data = await readFile(candidate);
				return new NextResponse(new Uint8Array(data), {
					headers: {
						"Cache-Control": "private, no-store",
						"Content-Length": String(data.byteLength),
						"Content-Type": "audio/wav",
						"X-Content-Type-Options": "nosniff",
					},
				});
			} catch {
				// Preview files have a worker-preview.wav/preview.wav fallback.
			}
		}

		return notFound();
	});
}
