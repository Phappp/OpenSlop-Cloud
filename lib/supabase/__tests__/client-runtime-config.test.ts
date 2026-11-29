import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/supabase/client");

const { createBrowserClient } = vi.hoisted(() => ({
	createBrowserClient: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createBrowserClient }));

const config = {
	supabaseUrl: "http://127.0.0.1:54321",
	supabaseAnonKey: "anon-key",
	blobBaseUrl: "http://127.0.0.1:54321/storage/v1/object/public/blob",
	localBucket: "blob",
	localMode: true,
};

describe("browser Supabase bootstrap", () => {
	beforeEach(() => {
		vi.resetModules();
		createBrowserClient.mockReset();
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValue(
					new Response(JSON.stringify(config), { status: 200 }),
				),
		);
	});

	it("does not construct Supabase before runtime config resolves", async () => {
		const deferred = Promise.withResolvers<Response>();
		vi.stubGlobal("fetch", vi.fn().mockReturnValue(deferred.promise));
		const { createClient } = await import("../client");

		const clientPromise = createClient();
		expect(createBrowserClient).not.toHaveBeenCalled();

		deferred.resolve(new Response(JSON.stringify(config), { status: 200 }));
		await clientPromise;
		expect(createBrowserClient).toHaveBeenCalledWith(
			config.supabaseUrl,
			config.supabaseAnonKey,
		);
	});

	it("returns one client for concurrent and later calls", async () => {
		const client = { auth: {} };
		createBrowserClient.mockReturnValue(client);
		const { createClient } = await import("../client");

		const [first, second] = await Promise.all([createClient(), createClient()]);
		const third = await createClient();

		expect(first).toBe(client);
		expect(second).toBe(client);
		expect(third).toBe(client);
		expect(createBrowserClient).toHaveBeenCalledTimes(1);
	});
});
