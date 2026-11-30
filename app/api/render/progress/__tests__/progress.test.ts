import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
vi.mock("@/lib/api/auth", () => ({
	getUser: () => mockGetUser(),
}));

const mockGetJob = vi.fn();
const mockUpdateJob = vi.fn();
vi.mock("@/lib/api/jobs", () => ({
	getJob: (...args: unknown[]) => mockGetJob(...args),
	updateJob: (...args: unknown[]) => mockUpdateJob(...args),
}));

vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn() },
}));

const { POST } = await import("@/app/api/render/progress/route");

const VALID_BODY = {
	renderId: "00000000-0000-4000-8000-000000000010",
	bucketName: "job",
};

const baseJob = {
	id: VALID_BODY.renderId,
	connector_type: "render" as const,
	status: "pending" as const,
	result: null,
	metadata: { progress: 0.42 },
	error: null,
	cost_usd: 0,
	created_at: new Date().toISOString(),
};

function makeRequest(body: unknown) {
	return new NextRequest(
		new URL("/api/render/progress", "http://localhost:3000"),
		{
			method: "POST",
			body: JSON.stringify(body),
			headers: { "Content-Type": "application/json" },
		},
	);
}

describe("POST /api/render/progress", () => {
	beforeEach(() => {
		mockGetUser.mockResolvedValue({ id: "user-1" });
		mockGetJob.mockResolvedValue(baseJob);
		mockUpdateJob.mockResolvedValue(undefined);
	});

	it("returns 401 when unauthenticated", async () => {
		mockGetUser.mockResolvedValue(null);

		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(401);
		expect(mockGetJob).not.toHaveBeenCalled();
	});

	it("rejects a provider bucket instead of accepting a forged backend handle", async () => {
		const res = await POST(
			makeRequest({
				...VALID_BODY,
				bucketName: "remotionlambda-useast1-abc123",
			}),
		);

		expect(res.status).toBe(400);
		expect(mockGetJob).not.toHaveBeenCalled();
	});

	it("returns owner-scoped progress", async () => {
		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ type: "progress", progress: 0.42 });
		expect(mockGetJob).toHaveBeenCalledWith(VALID_BODY.renderId, "user-1");
	});

	it("returns a not-found response for another user's or missing job", async () => {
		mockGetJob.mockResolvedValue(null);

		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(404);
	});

	it("reports a failed job without exposing provider internals", async () => {
		mockGetJob.mockResolvedValue({
			...baseJob,
			status: "failed",
			error: "Render failed",
		});

		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			type: "error",
			message: "Render failed",
		});
	});

	it("resolves a completed project asset", async () => {
		mockGetJob.mockResolvedValue({
			...baseJob,
			status: "completed",
			metadata: {},
			result: {
				id: "bundle-1",
				type: "video",
				provider: "remotion",
				result: { video: "output.mp4" },
				metadata: { bytes: 1234, durationSec: 3 },
			},
		});

		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			type: "done",
			url: "/assets/video/remotion/bundle-1/output.mp4",
			size: 1234,
			durationSec: 3,
		});
	});

	it("returns 500 when completed without a persisted asset", async () => {
		mockGetJob.mockResolvedValue({
			...baseJob,
			status: "completed",
			metadata: {},
			result: null,
		});

		const res = await POST(makeRequest(VALID_BODY));

		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({
			error: "Render completed without an asset",
		});
	});
});
