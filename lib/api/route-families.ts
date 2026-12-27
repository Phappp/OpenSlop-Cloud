import pick from "lodash/pick";
import type { z } from "zod";
import {
	isByokProvider,
	isLocalProvider,
} from "@/lib/connectors/provider-catalog";
import type { ConnectorType, ModelRef } from "@/lib/connectors/types";
import type { ProviderType, Providers } from "@/lib/providers/types";
import {
	byokModel,
	hostedModel,
	localModel,
	type BYOKModelRef,
} from "./generation-schema";
import { createJob } from "./jobs";
import { byokProviderFor } from "./providers/byok";
import { codexProviderFor } from "./providers/codex";
import { ezmakerProviderFor } from "./providers/ezmaker-ui";
import { mossProviderFor } from "./providers/moss";
import { omnivoiceProviderFor } from "./providers/omnivoice";
import { claudeLocalFor } from "./providers/claude-local";
import { hostedProviderFor } from "./providers/openslop";
import {
	createHostedRouteHandler,
	createSessionRouteHandler,
} from "./route-handler";

/**
 * Everything that differs between the two route families, in one place: who
 * a generation route lets in, how it names its models, whose key a picked
 * model runs on, and whether its streamed LLM spend is booked. A route picks a
 * family and a connector type; nothing else about it varies.
 */
export type RouteFamily<TPicked extends ModelRef> = {
	createHandler: typeof createHostedRouteHandler;
	model: (type: ConnectorType) => z.ZodType<TPicked>;
	providerFor: <K extends ProviderType>(
		userId: string,
		type: K,
		picked: TPicked,
		scope?: import("@/lib/workers/codex/worker").CodexJobScope,
	) => Promise<Providers[K]>;
	recordSpend: (
		userId: string,
		picked: TPicked & { projectId?: string },
		costUsd: number,
	) => Promise<unknown>;
};

export const HOSTED: RouteFamily<ModelRef> = {
	createHandler: createHostedRouteHandler,
	model: hostedModel,
	providerFor: async (_userId, type, picked) =>
		hostedProviderFor(type, picked.model),
	// LLM calls stream instead of queueing, so each is booked as a finished job.
	recordSpend: (userId, picked, costUsd) =>
		createJob({
			userId,
			projectId: picked.projectId,
			connectorType: "llm",
			request: pick(picked, "provider", "model"),
			status: "completed",
			costUsd,
		}),
};

export const BYOK: RouteFamily<BYOKModelRef> = {
	createHandler: createSessionRouteHandler,
	model: byokModel,
	providerFor: (userId, type, picked) =>
		byokProviderFor(userId, picked.provider, type),
	recordSpend: async () => {},
};

export const LOCAL: RouteFamily<ModelRef> = {
	createHandler: createSessionRouteHandler,
	model: localModel,
	providerFor: (userId, type, picked, scope) =>
		picked.provider === "claude-local"
			? claudeLocalFor(type)
			: picked.provider === "moss"
				? mossProviderFor(userId, type, picked.model, scope)
				: picked.provider === "ezmaker-ui"
					? ezmakerProviderFor(type, picked.model)
					: picked.provider === "omnivoice"
						? omnivoiceProviderFor(userId, type, picked.model, scope)
						: picked.provider === "vastai"
							? import("./providers/vastai").then(({ vastAiProviderFor }) =>
									vastAiProviderFor(type, picked.model, scope),
								)
							: codexProviderFor(userId, type, picked.model, scope),
	recordSpend: async () => {},
};

const isByokPick = (picked: ModelRef): picked is BYOKModelRef =>
	isByokProvider(picked.provider);

const isLocalPick = (picked: ModelRef) => isLocalProvider(picked.provider);

/** For the worker, which serves both families from one queue: the one place the server branches on the family. */
export const providerForPick = <K extends ProviderType>(
	userId: string,
	type: K,
	picked: ModelRef,
	scope?: import("@/lib/workers/codex/worker").CodexJobScope,
): Promise<Providers[K]> =>
	isByokPick(picked)
		? BYOK.providerFor(userId, type, picked)
		: isLocalPick(picked)
			? LOCAL.providerFor(userId, type, picked, scope)
			: HOSTED.providerFor(userId, type, picked);
