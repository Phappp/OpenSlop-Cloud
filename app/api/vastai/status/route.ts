import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { VastAiCli } from "@/lib/vastai/cli";
import type { VastAiConnectionStatus } from "@/lib/vastai/types";
import { deploymentVerificationFromEnv } from "@/lib/vastai/deployment-verification";

export async function GET() {
	return withSession("Vast.ai status", async () => {
		const checkedAt = new Date().toISOString();
		try {
			const cli = new VastAiCli();
			const deployment = deploymentVerificationFromEnv();
			const [user, instances] = await Promise.all([
				cli.showUser(),
				cli.showInstances(),
			]);
			const response: VastAiConnectionStatus = {
				connected: true,
				user,
				instances,
				deployment: { ready: deployment.ready, missing: deployment.missing },
				checkedAt,
			};
			return NextResponse.json(response);
		} catch (error) {
			const response: VastAiConnectionStatus = {
				connected: false,
				user: null,
				instances: [],
				deployment: deploymentVerificationFromEnv(),
				error: error instanceof Error ? error.message : "Vast.ai unavailable",
				checkedAt,
			};
			return NextResponse.json(response);
		}
	});
}
