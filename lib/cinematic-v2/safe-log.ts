const SECRET_KEY =
	/(key|token|secret|password|authorization|cookie|voice.?reference|reference.?path)/i;
const SECRET_VALUE =
	/((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)[^\s,;]+/gi;

export function redactV2LogValue(value: unknown, key?: string): unknown {
	if (key && SECRET_KEY.test(key)) return "[REDACTED]";
	if (typeof value === "string")
		return value.replace(SECRET_VALUE, "$1[REDACTED]");
	if (Array.isArray(value)) return value.map((item) => redactV2LogValue(item));
	if (value && typeof value === "object") {
		const result: Record<string, unknown> = {};
		for (const [childKey, childValue] of Object.entries(value))
			result[childKey] = redactV2LogValue(childValue, childKey);
		return result;
	}
	return value;
}

export type V2LogEvent = {
	timestamp: string;
	level: "debug" | "info" | "warn" | "error";
	project_id?: string;
	revision?: number;
	job_id?: string;
	stage?: string;
	attempt?: number;
	duration_ms?: number;
	provider_name?: string;
	provider_version?: string;
	error_code?: string;
	retryable?: boolean;
	safe_message: string;
	correlation_id: string;
	resource_metrics?: Record<string, unknown>;
};

export function safeV2LogLine(event: Omit<V2LogEvent, "timestamp">): string {
	return JSON.stringify(
		redactV2LogValue({
			...event,
			timestamp: new Date().toISOString(),
		}),
	);
}
