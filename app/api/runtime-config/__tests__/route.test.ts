import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, dynamic, revalidate } from "../route";

const RUNTIME_ENV = {
	OPENSLOP_RUNTIME_SUPABASE_URL: "http://127.0.0.1:54321",
	OPENSLOP_RUNTIME_SUPABASE_ANON_KEY: "anon-key",
	OPENSLOP_RUNTIME_BLOB_URL:
		"http://127.0.0.1:54321/storage/v1/object/public/blob",
	OPENSLOP_RUNTIME_LOCAL_BUCKET: "blob",
	OPENSLOP_RUNTIME_LOCAL_MODE: "1",
};

beforeEach(() => {
	vi.unstubAllEnvs();
	for (const [name, value] of Object.entries(RUNTIME_ENV))
		vi.stubEnv(name, value);
});

describe("GET /api/runtime-config", () => {
	it("is evaluated at request time rather than frozen into a build", () => {
		expect(dynamic).toBe("force-dynamic");
		expect(revalidate).toBe(0);
	});

	it("returns only the explicit public allowlist with safe headers", async () => {
		vi.stubEnv("SUPABASE_SECRET_KEY", "secret-must-not-be-returned");

		const response = await GET();
		const body = await response.json();

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(body).toEqual({
			supabaseUrl: RUNTIME_ENV.OPENSLOP_RUNTIME_SUPABASE_URL,
			supabaseAnonKey: RUNTIME_ENV.OPENSLOP_RUNTIME_SUPABASE_ANON_KEY,
			blobBaseUrl: RUNTIME_ENV.OPENSLOP_RUNTIME_BLOB_URL,
			localBucket: RUNTIME_ENV.OPENSLOP_RUNTIME_LOCAL_BUCKET,
			localMode: true,
		});
		expect(JSON.stringify(body)).not.toContain("secret-must-not-be-returned");
	});

	it("fails closed when a required public value is missing", async () => {
		vi.stubEnv("OPENSLOP_RUNTIME_SUPABASE_URL", undefined);

		const response = await GET();
		const text = await response.text();

		expect(response.status).toBe(503);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(text).toBe('{"error":"Runtime configuration unavailable"}');
	});

	it("fails closed for an invalid local-mode flag", async () => {
		vi.stubEnv("OPENSLOP_RUNTIME_LOCAL_MODE", "yes");

		const response = await GET();

		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({
			error: "Runtime configuration unavailable",
		});
	});

	it("fails closed when the public anon key equals a server secret", async () => {
		vi.stubEnv(
			"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
			RUNTIME_ENV.OPENSLOP_RUNTIME_SUPABASE_ANON_KEY,
		);

		const response = await GET();

		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({
			error: "Runtime configuration unavailable",
		});
	});

	it("supports the legacy launcher names when runtime names are absent", async () => {
		for (const name of Object.keys(RUNTIME_ENV)) vi.stubEnv(name, undefined);
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://legacy.example.com");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "legacy-anon");
		vi.stubEnv(
			"NEXT_PUBLIC_BLOB_URL",
			"https://legacy.example.com/storage/blob",
		);
		vi.stubEnv("NEXT_PUBLIC_LOCAL_BUCKET", "legacy-bucket");
		vi.stubEnv("NEXT_PUBLIC_OPENSLOP_LOCAL", "0");

		const response = await GET();

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			supabaseUrl: "https://legacy.example.com",
			supabaseAnonKey: "legacy-anon",
			blobBaseUrl: "https://legacy.example.com/storage/blob",
			localBucket: "legacy-bucket",
			localMode: false,
		});
	});
});
