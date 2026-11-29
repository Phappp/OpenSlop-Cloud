import { NextResponse } from "next/server";
import { readPublicRuntimeConfig } from "@/lib/server-runtime-config";

const responseHeaders = {
	"Cache-Control": "no-store",
	"X-Content-Type-Options": "nosniff",
};

const unavailableResponse = () =>
	NextResponse.json(
		{ error: "Runtime configuration unavailable" },
		{ status: 503, headers: responseHeaders },
	);

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public browser configuration only. Keep this object explicit: adding a
 * server env value here must be an intentional security review decision.
 */
export function GET() {
	const config = readPublicRuntimeConfig();
	if (!config) return unavailableResponse();

	return NextResponse.json(config, {
		status: 200,
		headers: responseHeaders,
	});
}
