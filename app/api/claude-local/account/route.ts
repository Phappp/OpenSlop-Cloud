import { localAccess } from "@/lib/api/providers/claude-local";
import { account, changeAccount } from "@/lib/providers/llm/claude-local";
export async function GET() {
	if (!(await localAccess())) return new Response(null, { status: 403 });
	try {
		return Response.json(await account(), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch {
		return new Response(null, { status: 503 });
	}
}
export async function POST(request: Request) {
	if (
		request.headers.get("x-openslop-account") !== "1" ||
		!(await localAccess())
	)
		return new Response(null, { status: 403 });
	const action = await request.text();
	if (action !== "login" && action !== "logout")
		return new Response(null, { status: 400 });
	try {
		await changeAccount(action);
		return GET();
	} catch {
		return new Response(null, { status: 502 });
	}
}
