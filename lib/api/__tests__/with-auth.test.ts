import { describe, expect, it, vi } from "vitest";
import { logger } from "../logger";
import { MissingProviderKeyError } from "../provider-keys";
import { withErrorEnvelope, withHostedBalance } from "../with-auth";

vi.mock("next/headers", () => ({
	headers: async () => new Headers({ "x-vercel-id": "iad1::abc-123" }),
}));

vi.mock("../logger", () => ({
	logger: { error: vi.fn() },
}));

vi.mock("../auth", () => ({
	getUser: async () => ({ id: "user-1" }),
}));

vi.mock("../provider-keys", () => ({
	MissingProviderKeyError: class MissingProviderKeyError extends Error {},
}));

describe("unexpected route errors", () => {
	it("does not apply hosted balance gating in local mode", async () => {
		const previous = process.env.NEXT_PUBLIC_OPENSLOP_LOCAL;
		process.env.NEXT_PUBLIC_OPENSLOP_LOCAL = "1";
		try {
			const response = await withHostedBalance("Image generation", async () =>
				Response.json({ ok: true }),
			);

			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({ ok: true });
		} finally {
			if (previous === undefined) delete process.env.NEXT_PUBLIC_OPENSLOP_LOCAL;
			else process.env.NEXT_PUBLIC_OPENSLOP_LOCAL = previous;
		}
	});

	it("returns an actionable 503 when local Supabase cannot be reached", async () => {
		const previous = process.env.NEXT_PUBLIC_OPENSLOP_LOCAL;
		process.env.NEXT_PUBLIC_OPENSLOP_LOCAL = "1";
		try {
			const response = await withErrorEnvelope("Image generation", async () => {
				throw new TypeError("fetch failed", {
					cause: { code: "ECONNREFUSED" },
				});
			});

			expect(response.status).toBe(503);
			expect(await response.json()).toEqual({
				error:
					"OpenSlop local services are unavailable. Restart npm run local and retry.",
				requestId: "iad1::abc-123",
			});
		} finally {
			if (previous === undefined) delete process.env.NEXT_PUBLIC_OPENSLOP_LOCAL;
			else process.env.NEXT_PUBLIC_OPENSLOP_LOCAL = previous;
		}
	});

	it("returns a generic message and logs the internal error under the platform request id", async () => {
		const internal =
			'Postgres error: relation "users_private_notes" does not exist';
		const response = await withErrorEnvelope("TestRoute", async () => {
			throw new Error(internal);
		});

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "TestRoute failed" });
		expect(logger.error).toHaveBeenCalledWith(
			{
				err: expect.objectContaining({ message: internal }),
				requestId: "iad1::abc-123",
			},
			"TestRoute failed",
		);
	});

	it("keeps the typed provider-key message on the 400 path", async () => {
		const response = await withErrorEnvelope("TestRoute", async () => {
			throw new MissingProviderKeyError("openslop");
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			error: "openslop",
		});
		expect(logger.error).not.toHaveBeenCalled();
	});
});
