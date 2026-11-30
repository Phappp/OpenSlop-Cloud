import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
vi.mock("@/lib/api/auth", () => ({
	getUser: () => mockGetUser(),
}));

const mockOwnsProject = vi.fn();
vi.mock("@/lib/api/projects", () => ({
	ownsProject: (...args: unknown[]) => mockOwnsProject(...args),
}));

const mockCreateJob = vi.fn();
const mockUpdateJob = vi.fn();
vi.mock("@/lib/api/jobs", () => ({
	createJob: (...args: unknown[]) => mockCreateJob(...args),
	updateJob: (...args: unknown[]) => mockUpdateJob(...args),
}));

const mockEnqueueJob = vi.fn();
vi.mock("@/lib/api/job-queue", () => ({
	enqueueJob: (...args: unknown[]) => mockEnqueueJob(...args),
}));

vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn() },
}));

const { POST } = await import("@/app/api/render/route");

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";

function makeRequest(body: unknown) {
	return new NextRequest(new URL("/api/render", "http://localhost:3000"), {
		method: "POST",
		body: JSON.stringify(body),
		headers: { "Content-Type": "application/json" },
	});
}

describe("POST /api/render", () => {
	beforeEach(() => {
		mockGetUser.mockResolvedValue({ id: "user-1" });
		mockOwnsProject.mockResolvedValue(true);
		mockCreateJob.mockResolvedValue({ id: "job-1" });
		mockUpdateJob.mockResolvedValue(undefined);
		mockEnqueueJob.mockResolvedValue(undefined);
	});

	it("returns 401 when unauthenticated", async () => {
		mockGetUser.mockResolvedValue(null);

		const res = await POST(
			makeRequest({ projectId: PROJECT_ID, resolution: "720p" }),
		);

		expect(res.status).toBe(401);
		expect(mockCreateJob).not.toHaveBeenCalled();
	});

	it("returns 400 for an invalid body", async () => {
		const res = await POST(
			makeRequest({ projectId: "not-a-guid", resolution: "720p" }),
		);

		expect(res.status).toBe(400);
		expect(mockCreateJob).not.toHaveBeenCalled();
	});

	it("hides a project the authenticated user does not own", async () => {
		mockOwnsProject.mockResolvedValue(false);

		const res = await POST(
			makeRequest({ projectId: PROJECT_ID, resolution: "720p" }),
		);

		expect(res.status).toBe(404);
		expect(mockCreateJob).not.toHaveBeenCalled();
	});

	it("creates and enqueues an owner-scoped render job", async () => {
		const res = await POST(
			makeRequest({ projectId: PROJECT_ID, resolution: "720p" }),
		);

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			renderId: "job-1",
			bucketName: "job",
		});
		expect(mockOwnsProject).toHaveBeenCalledWith(PROJECT_ID);
		expect(mockCreateJob).toHaveBeenCalledWith({
			userId: "user-1",
			projectId: PROJECT_ID,
			connectorType: "render",
			request: { projectId: PROJECT_ID, resolution: "720p" },
		});
		expect(mockEnqueueJob).toHaveBeenCalledWith("job-1");
	});

	it("marks the job failed when queue submission fails", async () => {
		mockEnqueueJob.mockRejectedValue(new Error("queue unavailable"));

		const res = await POST(
			makeRequest({ projectId: PROJECT_ID, resolution: "720p" }),
		);

		expect(res.status).toBe(500);

		expect(mockUpdateJob).toHaveBeenCalledWith("job-1", {
			status: "failed",
			error: "Failed to queue render job: queue unavailable",
		});
	});
});
