import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { readCodexStatus } from "@/lib/workers/codex-imagegen/status";

export async function GET() {
	return withSession("Codex status", async () => {
		const status = await readCodexStatus();
		return NextResponse.json({
			...status,
			worker: {
				available:
					status.installed && status.authenticated && status.imageGeneration,
				maxConcurrency: 1,
				executionMode: "authenticated-codex-cli",
			},
		});
	});
}
