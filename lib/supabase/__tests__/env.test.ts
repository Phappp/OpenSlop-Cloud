import { describe, expect, it, vi } from "vitest";
import { supabaseAnonKey, supabaseSecretKey, supabaseUrl } from "../env";

const CASES = [
	["OPENSLOP_RUNTIME_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", supabaseUrl],
	[
		"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
		"NEXT_PUBLIC_SUPABASE_ANON_KEY",
		supabaseAnonKey,
	],
	[
		"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
		"SUPABASE_SECRET_KEY",
		supabaseSecretKey,
	],
] as const;

describe("supabase env", () => {
	it.each(CASES)(
		"names %s when it is missing",
		(runtimeName, legacyName, read) => {
			vi.stubEnv(runtimeName, undefined);
			vi.stubEnv(legacyName, undefined);
			expect(read).toThrow(runtimeName);
		},
	);

	it.each(CASES)(
		"prefers the runtime value for %s",
		(runtimeName, legacyName, read) => {
			vi.stubEnv(runtimeName, "runtime-value");
			vi.stubEnv(legacyName, "legacy-value");
			expect(read()).toBe("runtime-value");
		},
	);

	it.each(CASES)(
		"supports the legacy value for %s",
		(runtimeName, legacyName, read) => {
			vi.stubEnv(runtimeName, undefined);
			vi.stubEnv(legacyName, "legacy-value");
			expect(read()).toBe("legacy-value");
		},
	);
});
