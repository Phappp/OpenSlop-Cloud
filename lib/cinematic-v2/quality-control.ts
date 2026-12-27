import {
	QcReportSchema,
	type QcCheck,
	type QcReport,
	type Timeline,
} from "./contracts";
import { validateTimeline } from "./contracts";
import type { AudioMetrics } from "./audio-qc";
import { assessAudioMetrics } from "./audio-qc";

export type V2QcInput = {
	targetArtifact: string;
	timeline: Timeline;
	audio?: AudioMetrics;
	additionalChecks?: readonly QcCheck[];
};

const statusFor = (checks: readonly QcCheck[]): QcReport["overall_status"] => {
	if (checks.some((check) => check.status === "FAIL")) return "FAIL";
	if (checks.some((check) => check.status === "REVIEW_REQUIRED"))
		return "REVIEW_REQUIRED";
	if (checks.some((check) => check.status === "WARN")) return "WARN";
	return "PASS";
};

export function buildV2QcReport(input: V2QcInput): QcReport {
	const checks: QcCheck[] = [];
	const timelineIssues = validateTimeline(input.timeline);
	checks.push({
		check_id: "timeline-integrity",
		severity: timelineIssues.length > 0 ? "ERROR" : "INFO",
		status: timelineIssues.length > 0 ? "FAIL" : "PASS",
		measured: timelineIssues.length,
		limit: 0,
		evidence: { ref: "timeline.v2", confidence: 1 },
		suggested_fix:
			timelineIssues.length > 0
				? timelineIssues.map((issue) => issue.message).join("; ")
				: undefined,
	});
	if (input.audio) checks.push(...assessAudioMetrics(input.audio));
	checks.push(...(input.additionalChecks ?? []));
	return QcReportSchema.parse({
		schema_version: "qc.v2",
		target_artifact: input.targetArtifact,
		checks,
		overall_status: statusFor(checks),
	});
}

export function canExportV2(
	report: QcReport,
	acceptedWarningCheckIds: ReadonlySet<string> = new Set(),
): boolean {
	return !report.checks.some(
		(check) =>
			check.status === "FAIL" ||
			(check.status === "REVIEW_REQUIRED" &&
				!acceptedWarningCheckIds.has(check.check_id)),
	);
}
