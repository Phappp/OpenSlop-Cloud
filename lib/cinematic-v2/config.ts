import { z } from "zod";

export const V2_PROFILE_IDS = [
	"legacy",
	"cpu-lite",
	"balanced",
	"cinematic-high",
	"preview",
] as const;

export const V2_FEATURE_FLAG_KEYS = [
	"v2Enabled",
	"smartTimeline",
	"voiceDirection",
	"omnivoiceAdapter",
	"consistencyQc",
	"hybridAnimation",
	"i2vEnabled",
	"subtitle",
	"localization",
	"audioDesign",
	"retentionRules",
	"retentionAnalytics",
	"automatedRepair",
] as const;

const DEFAULT_V2_FEATURE_FLAGS = {
	v2Enabled: false,
	smartTimeline: true,
	voiceDirection: true,
	omnivoiceAdapter: false,
	consistencyQc: true,
	hybridAnimation: true,
	i2vEnabled: false,
	subtitle: true,
	localization: false,
	audioDesign: true,
	retentionRules: true,
	retentionAnalytics: false,
	automatedRepair: true,
} as const;

export const V2FeatureFlagsSchema = z.object({
	v2Enabled: z.boolean().default(false),
	smartTimeline: z.boolean().default(true),
	voiceDirection: z.boolean().default(true),
	omnivoiceAdapter: z.boolean().default(false),
	consistencyQc: z.boolean().default(true),
	hybridAnimation: z.boolean().default(true),
	i2vEnabled: z.boolean().default(false),
	subtitle: z.boolean().default(true),
	localization: z.boolean().default(false),
	audioDesign: z.boolean().default(true),
	retentionRules: z.boolean().default(true),
	retentionAnalytics: z.boolean().default(false),
	automatedRepair: z.boolean().default(true),
});

export const V2EngineSettingsSchema = z
	.object({
		schemaVersion: z.literal("engine.v2").default("engine.v2"),
		mode: z.enum(["legacy", "v2"]).default("legacy"),
		profileId: z.enum(V2_PROFILE_IDS).default("legacy"),
		flags: V2FeatureFlagsSchema.default(DEFAULT_V2_FEATURE_FLAGS),
	})
	.strict();

export type V2FeatureFlags = z.infer<typeof V2FeatureFlagsSchema>;
export type V2EngineSettings = z.infer<typeof V2EngineSettingsSchema>;

export const DEFAULT_V2_ENGINE_SETTINGS = V2EngineSettingsSchema.parse({});

/** Missing settings are intentional: all existing projects remain legacy. */
export function resolveV2EngineSettings(
	settings: V2EngineSettings | undefined,
): V2EngineSettings {
	return settings
		? V2EngineSettingsSchema.parse(settings)
		: DEFAULT_V2_ENGINE_SETTINGS;
}

export function isV2Project(settings: V2EngineSettings | undefined): boolean {
	const resolved = resolveV2EngineSettings(settings);
	return resolved.mode === "v2" && resolved.flags.v2Enabled;
}

export function isV2FlagEnabled(
	settings: V2EngineSettings | undefined,
	flag: keyof V2FeatureFlags,
): boolean {
	const resolved = resolveV2EngineSettings(settings);
	return isV2Project(resolved) && resolved.flags[flag];
}
