import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { EzMakerImage } from "@/lib/providers/image/ezmaker-ui";

export async function GET() {
	return withSession("EzMaker UI status", async () => {
		const status = await new EzMakerImage().validate();
		return NextResponse.json({
			...status,
			worker: {
				available: status.ok,
				maxConcurrency: 1,
				executionMode: "visible-ezmaker-ui",
			},
		});
	});
}
