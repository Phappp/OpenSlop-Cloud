import { beforeEach, describe, expect, it, vi } from "vitest";
import { readRuntimeEnv, runtimeSecretValues } from "../runtime-env";

describe("server runtime environment boundary", () => {
	beforeEach(() => vi.unstubAllEnvs());

	it("prefers a server-only runtime name over a legacy public name", () => {
		vi.stubEnv("OPENSLOP_RUNTIME_BLOB_URL", "https://runtime.example.com");
		vi.stubEnv("NEXT_PUBLIC_BLOB_URL", "https://legacy.example.com");

		expect(
			readRuntimeEnv("OPENSLOP_RUNTIME_BLOB_URL", "NEXT_PUBLIC_BLOB_URL"),
		).toBe("https://runtime.example.com");
	});

	it("enumerates secret values without exposing their names or contents", () => {
		vi.stubEnv("OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY", "runtime-secret");
		vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret");

		expect(runtimeSecretValues()).toEqual(
			expect.arrayContaining(["runtime-secret", "service-secret"]),
		);
	});
});
