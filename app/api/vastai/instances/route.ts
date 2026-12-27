import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { withSession } from "@/lib/api/with-auth";
import { VastAiCli } from "@/lib/vastai/cli";
import { estimateOfferCost } from "@/lib/vastai/cost";
import {
	checkOffer,
	buildOfferQuery,
	VASTAI_GPU_PROFILES,
	VASTAI_POLICY,
} from "@/lib/vastai/policy";
import { MANAGED_INSTANCE_LABEL_PREFIX } from "@/lib/vastai/lifecycle";
import { deploymentVerificationFromEnv } from "@/lib/vastai/deployment-verification";

export async function GET() {
	return withSession("Vast.ai instances", async () => {
		const instances = await new VastAiCli().showInstances();
		return NextResponse.json({ instances });
	});
}

const createSchema = z.object({
	offerId: z.number().int().positive(),
	profileId: z.enum(
		VASTAI_GPU_PROFILES.map((profile) => profile.id) as [string, ...string[]],
	),
	confirmRental: z.literal(true, {
		error:
			"Explicit rental confirmation is required before a GPU can be created.",
	}),
	confirmModelCompatibility: z.literal(true, {
		error:
			"Model compatibility must be confirmed after the offline plan is reviewed.",
	}),
	label: z
		.string()
		.trim()
		.min(1)
		.max(80)
		.default("openslop-flux2-klein-test")
		.refine((value) => value.startsWith(MANAGED_INSTANCE_LABEL_PREFIX), {
			message: `Label must start with ${MANAGED_INSTANCE_LABEL_PREFIX}`,
		}),
});

/**
 * Creates a single on-demand instance only after the caller has confirmed the
 * offer, the cost guard, and the still-unverified model compatibility.
 */
export const POST = createSessionRouteHandler({
	schema: createSchema,
	label: "Vast.ai instance create",
	handle: async ({ input }) => {
		const deployment = deploymentVerificationFromEnv();
		if (!deployment.ready) {
			return NextResponse.json(
				{
					error: "Pinned deployment is not ready; no GPU rental was attempted.",
					missing: deployment.missing,
				},
				{ status: 409 },
			);
		}
		const profile = VASTAI_GPU_PROFILES.find(
			(item) => item.id === input.profileId,
		);
		if (!profile)
			return NextResponse.json(
				{ error: "Unknown GPU profile" },
				{ status: 400 },
			);

		const cli = new VastAiCli();
		const [offers, instances, user] = await Promise.all([
			cli.searchOffers(buildOfferQuery(profile)),
			cli.showInstances(),
			cli.showUser(),
		]);
		const offer = offers.find((item) => item.id === input.offerId);
		if (!offer) {
			return NextResponse.json(
				{ error: "The selected offer is no longer available; refresh offers." },
				{ status: 409 },
			);
		}
		const check = checkOffer(offer, profile);
		if (!check.eligible) {
			return NextResponse.json(
				{ error: "Offer no longer meets policy", reasons: check.reasons },
				{ status: 409 },
			);
		}
		const active = instances.filter((instance) =>
			[
				"running",
				"loading",
				"created",
				"rebooting",
				"frozen",
				"unknown",
				null,
			].includes(instance.actual_status ?? null),
		);
		if (active.length >= VASTAI_POLICY.maxConcurrentInstances) {
			return NextResponse.json(
				{
					error: "The one-GPU test limit is already in use.",
					activeInstances: active,
				},
				{ status: 409 },
			);
		}
		const estimate = estimateOfferCost(offer);
		if (
			!estimate.bandwidthPricingKnown ||
			!estimate.storagePricingKnown ||
			estimate.maxTotalUsd === null
		) {
			return NextResponse.json(
				{
					error: "Offer pricing is incomplete; GPU rental remains blocked.",
					reasons: estimate.notes,
					estimate,
				},
				{ status: 409 },
			);
		}
		if (!estimate.withinBudget) {
			return NextResponse.json(
				{ error: "Offer exceeds the $5 test budget.", estimate },
				{ status: 409 },
			);
		}
		const availableFunds = Math.max(user.balance ?? 0, user.credit ?? 0);
		if (availableFunds < estimate.maxTotalUsd) {
			return NextResponse.json(
				{
					error:
						"Vast.ai available funds are below the worst-case test estimate.",
					availableFunds,
					estimate,
				},
				{ status: 402 },
			);
		}

		const result = await cli.createInstance({
			offerId: offer.id,
			image: VASTAI_POLICY.image,
			diskGb: VASTAI_POLICY.diskGb,
			label: input.label,
			direct: true,
			cancelUnavailable: true,
		});
		return NextResponse.json(
			{ result, offer, estimate, policy: VASTAI_POLICY },
			{ status: 201 },
		);
	},
});
