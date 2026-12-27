import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/with-auth";
import { VastAiCli } from "@/lib/vastai/cli";
import { estimateOfferCost } from "@/lib/vastai/cost";
import {
	buildDurationScenarioMatrix,
	distilledRuntimeBenchmarkStatus,
	rankOffersForBatch,
	VASTAI_SCENARIO_DURATIONS_MINUTES,
	VASTAI_SCENARIO_IMAGE_COUNTS,
} from "@/lib/vastai/runtime-estimator";
import { VASTAI_DEFAULT_QUERY } from "@/lib/vastai/defaults";
import {
	buildOfferQuery,
	VASTAI_GPU_PROFILES,
	VASTAI_POLICY,
} from "@/lib/vastai/policy";

function nonNegativeQueryNumber(value: string | null): number {
	const parsed = value === null ? 0 : Number(value);
	return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

export async function GET(request: Request) {
	return withSession("Vast.ai offer search", async () => {
		const searchParams = new URL(request.url).searchParams;
		const query = searchParams.get("query")?.trim() || VASTAI_DEFAULT_QUERY;
		const requested = searchParams.get("profile")?.trim();
		const referenceUploadGb = nonNegativeQueryNumber(
			searchParams.get("referenceUploadGb"),
		);
		const outputDownloadGbParam = searchParams.get("outputDownloadGb");
		const generatedOutputDownloadGb =
			outputDownloadGbParam === null
				? undefined
				: nonNegativeQueryNumber(outputDownloadGbParam);
		const imageCount = Math.max(
			1,
			Math.floor(nonNegativeQueryNumber(searchParams.get("images")) || 40),
		);
		const costWorkload = { referenceUploadGb, generatedOutputDownloadGb };
		const profiles = requested
			? VASTAI_GPU_PROFILES.filter((profile) => profile.id === requested)
			: VASTAI_GPU_PROFILES;
		const cli = new VastAiCli();
		const searches = await Promise.all(
			profiles.map(async (profile) => {
				const profileQuery = requested ? query : buildOfferQuery(profile);
				const offers = await cli.searchOffers(profileQuery);
				const dynamic = rankOffersForBatch({
					offers,
					profile,
					imageCount,
					referenceUploadGb,
					outputDownloadGb: generatedOutputDownloadGb,
				});
				const eligible = dynamic
					.filter((assessment) => assessment.eligible)
					.map((assessment) => assessment.offer);
				const best = eligible[0] ?? null;
				const rejected = dynamic
					.filter((assessment) => !assessment.eligible)
					.slice(0, 10)
					.map((assessment) => ({
						id: assessment.offer.id,
						reasons: assessment.reasons,
					}));
				const assessments = dynamic.map((assessment) => ({
					id: assessment.offer.id,
					eligible: assessment.eligible,
					reasons: assessment.reasons,
					cost: assessment.cost,
					scenarios: buildDurationScenarioMatrix({
						offer: assessment.offer,
						durations: VASTAI_SCENARIO_DURATIONS_MINUTES,
						imageCounts: VASTAI_SCENARIO_IMAGE_COUNTS,
						budgetUsd: VASTAI_POLICY.maxTestBudgetUsd,
						referenceUploadGb,
					}),
				}));
				return {
					profileId: profile.id,
					query: profileQuery,
					offers: eligible,
					bestOffer: best,
					estimate: best
						? estimateOfferCost(best, undefined, costWorkload)
						: null,
					imageCount,
					benchmark: distilledRuntimeBenchmarkStatus(),
					assessments,
					rejected,
				};
			}),
		);
		return NextResponse.json({
			query,
			policy: VASTAI_POLICY,
			profiles,
			workload: { referenceUploadGb, generatedOutputDownloadGb },
			searches,
		});
	});
}
