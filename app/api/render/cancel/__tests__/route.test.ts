import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
vi.mock("@/lib/api/auth", () => ({
	getUser: () => mockGetUser(),
}));

const mockCancelRenderJob = vi.fn();
vi.mock("@/lib/api/render-job", () => ({
	cancelRenderJob: (...args: unknown[]) => mockCancelRenderJob(...args),
}));

vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn() },
}));

const { POST } = await import("@/app/api/render/cancel/route");

const VALID_BODY = {
	renderId: "00000000-0000-4000-8000-000000000010",
	bucketName: "job",
};

function makeRequest(body: unknown) {
	return new NextRequest(
		new URL("/api/render/cancel", "http://localhost:3000"),
		{
			method: "POST",
			body: JSON.stringify(body),
			headers: { "Content-Type": "application/json" },
		},
	);
}

describe("POST /api/render/cancel", () => {
	beforeEach(() => {
		mockGetUser.mockResolvedValue({ id: "user-1" });
		mockCancelRenderJob.mockResolvedValue(true);
	});

	it("requires authentication", async () => {
		mockGetUser.mockResolvedValue(null);

		const response = await POST(makeRequest(VALID_BODY));

		expect(response.status).toBe(401);
		expect(mockCancelRenderJob).not.toHaveBeenCalled();
	});

	it("hides a render that is not owned by the caller", async () => {
		mockCancelRenderJob.mockResolvedValue(false);

		const response = await POST(makeRequest(VALID_BODY));

		expect(response.status).toBe(404);
	});

	it("cancels the owner-scoped job", async () => {
		const response = await POST(makeRequest(VALID_BODY));

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "cancelled" });
		expect(mockCancelRenderJob).toHaveBeenCalledWith(
			VALID_BODY.renderId,
			"user-1",
		);
	});

	it("rejects a backend bucket supplied by the client", async () => {
		const response = await POST(
			makeRequest({ ...VALID_BODY, bucketName: "local" }),
		);

		expect(response.status).toBe(400);
		expect(mockCancelRenderJob).not.toHaveBeenCalled();
	});
});
