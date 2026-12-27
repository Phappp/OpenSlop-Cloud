import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { isLocalMode } from "@/lib/local-mode";
import {
	listVoiceCloneProfiles,
	voiceCloneRoot,
} from "@/lib/cinematic-v2/voice-clone-profile";

export const dynamic = "force-dynamic";

export async function GET() {
	return withSession("OmniVoice clone profiles", async () => {
		if (!isLocalMode()) {
			return NextResponse.json(
				{
					available: false,
					root: null,
					profiles: [],
					message: "Voice clone management is available in local mode only.",
				},
				{ headers: { "Cache-Control": "no-store" } },
			);
		}

		const { root, profiles } = await listVoiceCloneProfiles();
		return NextResponse.json(
			{ available: true, root: root || voiceCloneRoot(), profiles },
			{ headers: { "Cache-Control": "no-store" } },
		);
	});
}
