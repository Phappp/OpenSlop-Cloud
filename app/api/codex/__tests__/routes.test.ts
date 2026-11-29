import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockCreateJob = vi.fn();
const mockEnqueueJob = vi.fn();
const mockUpdateJob = vi.fn();
vi.mock("@/lib/api/jobs", () => ({
	createJob: (...args: unknown[]) => mockCreateJob(...args),
	updateJob: (...args: unknown[]) => mockUpdateJob(...args),
	getJob: vi.fn(),
}));
vi.mock("@/lib/api/job-queue", () => ({
	enqueueJob: (...args: unknown[]) => mockEnqueueJob(...args),
}));
vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn() },
}));
const mockGetUser = vi.fn();
vi.mock("@/lib/api/auth", () => ({ getUser: () => mockGetUser() }));
const mockOwnsProject = vi.fn();
vi.mock("@/lib/api/projects", () => ({
	ownsProject: (...args: unknown[]) => mockOwnsProject(...args),
}));
const mockReadBalance = vi.fn();
vi.mock("@/lib/user/balance", () => ({
	readBalanceUsd: (...args: unknown[]) => mockReadBalance(...args),
	balanceLevel: vi.fn(),
}));

const { POST } = await import("@/app/api/codex/image/route");

const PROJECT_ID = "00000000-0000-4000-8000-000000000000";

const post = (body: Record<string, unknown>) =>
	POST(
		new NextRequest("http://localhost:3000/api/codex/image", {
			method: "POST",
			body: JSON.stringify(body),
		}),
	);

describe("POST /api/codex/image", () => {
	beforeEach(() => {
		mockCreateJob.mockClear();
		mockEnqueueJob.mockClear();
		mockGetUser.mockClear();
		mockOwnsProject.mockClear();
		mockCreateJob.mockImplementation(async () => ({ id: "job-codex" }));
		mockEnqueueJob.mockImplementation(async () => undefined);
		mockGetUser.mockResolvedValue({ id: "user-1" });
		mockOwnsProject.mockResolvedValue(true);
		mockReadBalance.mockClear();
	});

	it("queues a Codex job without checking hosted balance", async () => {
		const response = await post({
			prompt: "a village at sunset",
			provider: "codex",
			model: "Codex ImageGen",
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			jobId: "job-codex",
			status: "pending",
		});
		expect(mockReadBalance).not.toHaveBeenCalled();
		expect(mockCreateJob).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: "user-1",
				connectorType: "image",
				request: expect.objectContaining({
					provider: "codex",
					model: "Codex ImageGen",
				}),
			}),
		);
		expect(mockEnqueueJob).toHaveBeenCalledWith("job-codex");
	});

	it("accepts the project-scoped request used by the editor", async () => {
		const response = await post({
			prompt: "a village at sunset",
			projectId: PROJECT_ID,
			provider: "codex",
			model: "Codex ImageGen",
			resolution: "1152p",
		});

		expect(response.status).toBe(200);
		expect(mockOwnsProject).toHaveBeenCalledExactlyOnceWith(PROJECT_ID);
		expect(mockCreateJob).toHaveBeenCalledWith({
			userId: "user-1",
			projectId: PROJECT_ID,
			connectorType: "image",
			request: {
				prompt: "a village at sunset",
				provider: "codex",
				model: "Codex ImageGen",
				resolution: "1152p",
			},
		});
	});

	it("rejects a model that Codex does not serve", async () => {
		const response = await post({
			prompt: "a village",
			provider: "codex",
			model: "not-codex-imagegen",
		});

		expect(response.status).toBe(400);
		expect(mockCreateJob).not.toHaveBeenCalled();
	});
});
