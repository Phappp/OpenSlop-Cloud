import { z } from "zod";
import { VASTAI_POLICY, VASTAI_GPU_PROFILES } from "./policy";
import { VASTAI_OPERATION_MODES, VASTAI_RENTAL_MODES } from "./types";

export const VASTAI_SETTINGS_SCHEMA = z.object({
	operationMode: z.enum(VASTAI_OPERATION_MODES).default("ephemeral"),
	rentalMode: z.enum(VASTAI_RENTAL_MODES).default("manual"),
	gpuPreference: z.enum(
		VASTAI_GPU_PROFILES.map((profile) => profile.id) as [string, ...string[]],
	),
	maxPrice3060Usd: z.number().min(0).max(0.09),
	maxPrice3090Usd: z.number().min(0).max(0.2),
	minSystemRamGb: z.number().int().min(32),
	diskGb: z.number().int().min(32),
	verifiedOnly: z.literal(true),
	minReliability: z.number().min(0.99).max(1),
	rentalType: z.literal("on-demand"),
	budgetUsd: z.number().min(0).max(5),
	dailyBudgetUsd: z.number().min(0).max(100),
	monthlyBudgetUsd: z.number().min(0).max(1_000),
	maxRuntimeMinutes: z.number().int().min(1).max(120),
	idleTimeoutMinutes: z.number().int().min(1).max(5),
	autoStart: z.boolean().default(true),
	autoStop: z.literal(true),
	maxConcurrentInstances: z.literal(1),
	consentRequired: z.literal(true),
});

export type VastAiSettings = z.infer<typeof VASTAI_SETTINGS_SCHEMA>;

export const DEFAULT_VASTAI_SETTINGS: VastAiSettings = {
	operationMode: "ephemeral",
	rentalMode: "manual",
	gpuPreference: "rtx-3060",
	maxPrice3060Usd: 0.09,
	maxPrice3090Usd: 0.2,
	minSystemRamGb: VASTAI_POLICY.minSystemRamGb,
	diskGb: VASTAI_POLICY.diskGb,
	verifiedOnly: true,
	minReliability: VASTAI_POLICY.minReliability,
	rentalType: "on-demand",
	budgetUsd: VASTAI_POLICY.maxTestBudgetUsd,
	dailyBudgetUsd: 5,
	monthlyBudgetUsd: 20,
	maxRuntimeMinutes: VASTAI_POLICY.maxTestRuntimeMinutes,
	idleTimeoutMinutes: VASTAI_POLICY.idleTimeoutMinutes,
	autoStart: true,
	autoStop: true,
	maxConcurrentInstances: 1,
	consentRequired: true,
};

export const VASTAI_SETTINGS_COLUMNS = [
	"operation_mode",
	"rental_mode",
	"gpu_preference",
	"max_price_3060_usd",
	"max_price_3090_usd",
	"min_system_ram_gb",
	"disk_gb",
	"verified_only",
	"min_reliability",
	"rental_type",
	"budget_usd",
	"daily_budget_usd",
	"monthly_budget_usd",
	"max_runtime_minutes",
	"idle_timeout_minutes",
	"auto_start",
	"auto_stop",
	"max_concurrent_instances",
	"consent_required",
].join(",");

export function settingsFromRow(
	row: Record<string, unknown> | null,
): VastAiSettings {
	if (!row) return DEFAULT_VASTAI_SETTINGS;
	return VASTAI_SETTINGS_SCHEMA.parse({
		operationMode: row.operation_mode ?? "ephemeral",
		rentalMode: row.rental_mode ?? "manual",
		gpuPreference: row.gpu_preference,
		maxPrice3060Usd: row.max_price_3060_usd,
		maxPrice3090Usd: row.max_price_3090_usd,
		minSystemRamGb: row.min_system_ram_gb,
		diskGb: row.disk_gb,
		verifiedOnly: row.verified_only,
		minReliability: row.min_reliability,
		rentalType: row.rental_type,
		budgetUsd: row.budget_usd,
		dailyBudgetUsd: row.daily_budget_usd ?? 5,
		monthlyBudgetUsd: row.monthly_budget_usd ?? 20,
		maxRuntimeMinutes: row.max_runtime_minutes,
		idleTimeoutMinutes: row.idle_timeout_minutes,
		autoStart: row.auto_start,
		autoStop: row.auto_stop,
		maxConcurrentInstances: row.max_concurrent_instances,
		consentRequired: row.consent_required,
	});
}

export function settingsToRow(userId: string, settings: VastAiSettings) {
	return {
		user_id: userId,
		operation_mode: settings.operationMode,
		rental_mode: settings.rentalMode,
		gpu_preference: settings.gpuPreference,
		max_price_3060_usd: settings.maxPrice3060Usd,
		max_price_3090_usd: settings.maxPrice3090Usd,
		min_system_ram_gb: settings.minSystemRamGb,
		disk_gb: settings.diskGb,
		verified_only: settings.verifiedOnly,
		min_reliability: settings.minReliability,
		rental_type: settings.rentalType,
		budget_usd: settings.budgetUsd,
		daily_budget_usd: settings.dailyBudgetUsd,
		monthly_budget_usd: settings.monthlyBudgetUsd,
		max_runtime_minutes: settings.maxRuntimeMinutes,
		idle_timeout_minutes: settings.idleTimeoutMinutes,
		auto_start: settings.autoStart,
		auto_stop: settings.autoStop,
		max_concurrent_instances: settings.maxConcurrentInstances,
		consent_required: settings.consentRequired,
	};
}
