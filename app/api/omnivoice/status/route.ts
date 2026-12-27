import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { readOmniVoiceStatus } from "@/lib/workers/omnivoice-tts/model";

export async function GET() {
	return withSession("OmniVoice status", async () => {
		const status = await readOmniVoiceStatus();
		return NextResponse.json({
			...status,
			worker: {
				available: status.ready,
				maxConcurrency: 1,
				executionMode: "official-omnivoice-pytorch",
			},
		});
	});
}
