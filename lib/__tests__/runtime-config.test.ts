import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	loadRuntimeConfig,
	RuntimeConfigSchema,
	type RuntimeConfig,
} from "../runtime-config";

const validConfig: RuntimeConfig = {
	supabaseUrl: "http://127.0.0.1:54321",
	supabaseAnonKey: "anon-key",
	blobBaseUrl: "http://127.0.0.1:54321/storage/v1/object/public/blob",
	localBucket: "blob",
	localMode: true,
};

describe("runtime configuration contract", () => {
	it("rejects secret-shaped fields instead of widening the public contract", () => {
		expect(
			RuntimeConfigSchema.safeParse({
				...validConfig,
				SUPABASE_SECRET_KEY: "must-not-cross-the-boundary",
			}),
		).toMatchObject({ success: false });
	});

	it("accepts only the approved public fields", () => {
		expect(RuntimeConfigSchema.parse(validConfig)).toEqual(validConfig);
	});
});

describe("loadRuntimeConfig", () => {
	beforeEach(() => {
		vi.unstubAllGlobals();
	});

	it("fetches same-origin config and validates it before returning", async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(validConfig), {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		);
		vi.stubGlobal("fetch", fetchMock);

		await expect(loadRuntimeConfig()).resolves.toEqual(validConfig);
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/runtime-config",
			expect.objectContaining({ credentials: "same-origin" }),
		);
	});

	it("does not return an invalid response or leak its fields in the error", async () => {
		vi.resetModules();
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(
					JSON.stringify({
						supabaseUrl: "not-a-url",
						SUPABASE_SECRET_KEY: "secret-value",
					}),
					{ status: 200 },
				),
			),
		);
		const { loadRuntimeConfig: loadFreshRuntimeConfig } =
			await import("../runtime-config");

		const failure = loadFreshRuntimeConfig();
		await expect(failure).rejects.toThrow("Runtime configuration");
		await expect(failure).rejects.not.toThrow("secret-value");
	});
});
