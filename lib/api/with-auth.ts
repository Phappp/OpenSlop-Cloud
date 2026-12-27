import type { User } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { getUser } from "./auth";
import { createClient } from "@/lib/supabase/server";
import { balanceLevel, readBalanceUsd } from "@/lib/user/balance";
import { isLocalMode } from "@/lib/local-mode";
import { MissingProviderKeyError } from "./provider-keys";
import { logger } from "./logger";
import {
	badRequest,
	outOfBalance,
	serverError,
	serviceUnavailable,
	unauthorized,
} from "./response";

type RouteBody = (user: User) => Promise<Response>;

const LOCAL_SERVICE_UNAVAILABLE_MESSAGE =
	"OpenSlop local services are unavailable. Restart npm run local and retry.";

function errorChain(error: unknown): string {
	const messages: string[] = [];
	let current: unknown = error;
	while (current && typeof current === "object") {
		const value = current as {
			message?: unknown;
			cause?: unknown;
			code?: unknown;
		};
		if (typeof value.message === "string") messages.push(value.message);
		if (typeof value.code === "string") messages.push(value.code);
		current = value.cause;
	}
	return messages.join(" ");
}

function isLocalServiceUnavailable(error: unknown): boolean {
	if (!isLocalMode()) return false;
	return /fetch failed|econnrefused|enotfound|network request failed/i.test(
		errorChain(error),
	);
}

export async function withErrorEnvelope(
	label: string,
	run: () => Promise<Response>,
): Promise<Response> {
	try {
		return await run();
	} catch (error) {
		const requestId = (await headers()).get("x-vercel-id");
		// An unconnected provider is the caller's to fix, so it comes back as a 400.
		if (error instanceof MissingProviderKeyError)
			return badRequest(error.message);
		if (isLocalServiceUnavailable(error)) {
			logger.error(
				{ err: error, requestId, category: "local-services-unavailable" },
				`${label} failed`,
			);
			return serviceUnavailable(LOCAL_SERVICE_UNAVAILABLE_MESSAGE, requestId);
		}
		logger.error({ err: error, requestId }, `${label} failed`);
		return serverError(`${label} failed`);
	}
}

export const withSession = (label: string, run: RouteBody) =>
	withErrorEnvelope(label, async () => {
		const user = await getUser();
		return user ? run(user) : unauthorized();
	});

// Post-paid: jobs already running may take the balance a little below zero.
export const withHostedBalance = (label: string, run: RouteBody) =>
	withSession(label, async (user) => {
		// Local mode uses mock/in-process providers. The hosted account balance is
		// not a local billing gate; production routes remain balance-protected.
		if (isLocalMode()) return run(user);

		return balanceLevel(await readBalanceUsd(await createClient())) === "empty"
			? outOfBalance()
			: run(user);
	});
