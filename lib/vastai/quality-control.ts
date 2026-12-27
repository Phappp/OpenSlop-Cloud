import { createHash } from "node:crypto";
import type { VastAiQualityMetrics } from "./types";

export type QualityDecision = {
	accepted: boolean;
	reason: string;
	metrics: VastAiQualityMetrics;
};

export function sha256Bytes(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export function assessGeneratedImage(input: {
	bytes?: Uint8Array;
	technicalSuccess: boolean;
	duplicate: boolean;
	visualQualityPass?: boolean;
	characterConsistency?: number;
	backgroundConsistency?: number;
	styleConsistency?: number;
	promptAdherence?: number;
	failureReason?: string;
}): QualityDecision {
	const metrics: VastAiQualityMetrics = {
		technicalSuccess: input.technicalSuccess,
		visualQualityPass: input.visualQualityPass ?? null,
		characterConsistency: input.characterConsistency ?? null,
		backgroundConsistency: input.backgroundConsistency ?? null,
		styleConsistency: input.styleConsistency ?? null,
		promptAdherence: input.promptAdherence ?? null,
		duplicate: input.duplicate,
		...(input.failureReason ? { failureReason: input.failureReason } : {}),
	};
	if (!input.technicalSuccess)
		return {
			accepted: false,
			reason: input.failureReason ?? "technical-failure",
			metrics,
		};
	if (input.duplicate)
		return { accepted: false, reason: "duplicate-image", metrics };
	if (input.visualQualityPass !== true)
		return { accepted: false, reason: "visual-review-required", metrics };
	return { accepted: true, reason: "accepted", metrics };
}

export function qualityRollup(decisions: readonly QualityDecision[]): {
	technicalSuccessRate: number;
	visualQualityPassRate: number | null;
	acceptedRate: number;
	duplicateCount: number;
	failedReasons: Record<string, number>;
} {
	const total = decisions.length;
	const technical = decisions.filter(
		(item) => item.metrics.technicalSuccess,
	).length;
	const visualReviewed = decisions.filter(
		(item) => item.metrics.visualQualityPass !== null,
	);
	const accepted = decisions.filter((item) => item.accepted).length;
	const failedReasons: Record<string, number> = {};
	for (const decision of decisions.filter((item) => !item.accepted))
		failedReasons[decision.reason] = (failedReasons[decision.reason] ?? 0) + 1;
	return {
		technicalSuccessRate: total ? technical / total : 0,
		visualQualityPassRate: visualReviewed.length
			? visualReviewed.filter((item) => item.metrics.visualQualityPass === true)
					.length / visualReviewed.length
			: null,
		acceptedRate: total ? accepted / total : 0,
		duplicateCount: decisions.filter((item) => item.metrics.duplicate).length,
		failedReasons,
	};
}
