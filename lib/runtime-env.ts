/**
 * Read server-only runtime names dynamically so Next.js cannot replace a
 * build-time NEXT_PUBLIC_* literal in the compiled server bundle.
 */
export function readRuntimeEnv(
	runtimeName: string,
	legacyName?: string,
): string | undefined {
	return (
		process.env[runtimeName] ??
		(legacyName ? process.env[legacyName] : undefined)
	);
}

const SECRET_ENV_NAMES = [
	"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
	"SUPABASE_SECRET_KEY",
	"SUPABASE_SERVICE_ROLE_KEY",
	"SERVICE_ROLE_KEY",
	"SUPABASE_SERVICE_ROLE",
] as const;

/** Values only; callers must never serialize this result. */
export function runtimeSecretValues(): string[] {
	return SECRET_ENV_NAMES.map((name) => readRuntimeEnv(name)).filter(
		(value): value is string => Boolean(value),
	);
}
