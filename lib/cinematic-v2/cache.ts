import { createHash } from "node:crypto";

type JsonValue =
	| null
	| boolean
	| number
	| string
	| JsonValue[]
	| { [key: string]: JsonValue };

function normalize(value: unknown): JsonValue {
	if (value === null || typeof value === "string" || typeof value === "boolean")
		return value;
	if (typeof value === "number") {
		if (!Number.isFinite(value))
			throw new Error("Cache key cannot contain a non-finite number");
		return value;
	}
	if (Array.isArray(value)) return value.map(normalize);
	if (typeof value === "object") {
		const result: Record<string, JsonValue> = {};
		for (const key of Object.keys(value).sort())
			result[key] = normalize((value as Record<string, unknown>)[key]);
		return result;
	}
	throw new Error("Cache key contains an unsupported value");
}

export const stableJson = (value: unknown): string =>
	JSON.stringify(normalize(value));

export function sha256(value: string | Buffer): string {
	return createHash("sha256").update(value).digest("hex");
}

export function createV2CacheKey(input: {
	projectId: string;
	revision: number;
	stage: string;
	profile: string;
	provider?: string;
	modelVersion?: string;
	voiceVersion?: string;
	seed?: number;
	prompt?: string;
	upstream?: readonly string[];
	adapterVersion: string;
}): string {
	return sha256(stableJson(input));
}
