import { RuntimeConfigSchema, type RuntimeConfig } from "@/lib/runtime-config";
import { readRuntimeEnv, runtimeSecretValues } from "@/lib/runtime-env";

const publicRuntimeValues = {
	supabaseUrl: [
		"OPENSLOP_RUNTIME_SUPABASE_URL",
		"NEXT_PUBLIC_SUPABASE_URL",
	] as const,
	supabaseAnonKey: [
		"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
		"NEXT_PUBLIC_SUPABASE_ANON_KEY",
	] as const,
	blobBaseUrl: ["OPENSLOP_RUNTIME_BLOB_URL", "NEXT_PUBLIC_BLOB_URL"] as const,
	localBucket: [
		"OPENSLOP_RUNTIME_LOCAL_BUCKET",
		"NEXT_PUBLIC_LOCAL_BUCKET",
	] as const,
	localMode: [
		"OPENSLOP_RUNTIME_LOCAL_MODE",
		"NEXT_PUBLIC_OPENSLOP_LOCAL",
	] as const,
} as const;

const read = (names: readonly [string, string]) =>
	readRuntimeEnv(names[0], names[1]);

/** Build the public response from runtime-only server configuration. */
export function readPublicRuntimeConfig(): RuntimeConfig | null {
	const raw = {
		supabaseUrl: read(publicRuntimeValues.supabaseUrl),
		supabaseAnonKey: read(publicRuntimeValues.supabaseAnonKey),
		blobBaseUrl: read(publicRuntimeValues.blobBaseUrl),
		localBucket: read(publicRuntimeValues.localBucket),
		localMode:
			read(publicRuntimeValues.localMode) === "1"
				? true
				: read(publicRuntimeValues.localMode) === "0"
					? false
					: undefined,
	};
	const parsed = RuntimeConfigSchema.safeParse(raw);
	if (!parsed.success) return null;

	// If a launcher accidentally maps a secret into the public anon slot, fail
	// closed instead of returning that value to a browser.
	if (runtimeSecretValues().includes(parsed.data.supabaseAnonKey)) return null;
	return parsed.data;
}
