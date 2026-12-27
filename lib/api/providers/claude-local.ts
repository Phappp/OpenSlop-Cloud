import { headers } from "next/headers";
import { isLocalMode } from "@/lib/local-mode";
import type { ProviderType, Providers } from "@/lib/providers/types";
import { getUser } from "../auth";

export async function localAccess() {
	if (!isLocalMode()) return false;
	const h = await headers();
	const host = h.get("host");
	if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host))
		return false;
	const origin = h.get("origin");
	if (origin && origin !== "http://" + host && origin !== "https://" + host)
		return false;
	return (await getUser())?.email === "local@openslop.local";
}

export async function claudeLocalFor<K extends ProviderType>(
	type: K,
): Promise<Providers[K]> {
	if (type !== "llm" || !(await localAccess()))
		throw new Error("Claude Code requires a local OpenSlop session");
	const { ClaudeLocal } = await import("@/lib/providers/llm/claude-local");
	return new ClaudeLocal() as unknown as Providers[K];
}
