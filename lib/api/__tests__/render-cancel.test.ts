import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderBackend } from "@/lib/render/render-api";

const mockGetRenderControlJob = vi.fn();
const mockUpdateJob = vi.fn();
vi.mock("../jobs", () => ({
	getRenderControlJob: (...args: unknown[]) => mockGetRenderControlJob(...args),
	updateJob: (...args: unknown[]) => mockUpdateJob(...args),
}));

const { cancelRenderJob } = await import("../render-job");

const HANDLE = { renderId: "render-1", bucketName: "local" } as const;

const job = (status: "pending" | "completed") => ({
	id: "job-1",
	user_id: "user-1",
	project_id: "project-1",
	connector_type: "render" as const,
	status,
	metadata: { backendHandle: HANDLE, progress: 0.2 },
});

describe("cancelRenderJob", () => {
	beforeEach(() => {
		mockGetRenderControlJob.mockReset();
		mockUpdateJob.mockReset();
	});

	it("cancels only the owner-scoped active job and records failure", async () => {
		mockGetRenderControlJob.mockResolvedValue(job("pending"));
		const cancel = vi.fn().mockResolvedValue(undefined);
		const backend = { cancel } as unknown as RenderBackend;

		await expect(cancelRenderJob("job-1", "user-1", backend)).resolves.toBe(
			true,
		);

		expect(mockGetRenderControlJob).toHaveBeenCalledWith("job-1", "user-1");
		expect(cancel).toHaveBeenCalledWith(HANDLE);
		expect(mockUpdateJob).toHaveBeenCalledWith("job-1", {
			status: "failed",
			error: "Render cancelled",
			metadata: { backendHandle: HANDLE, progress: 0 },
		});
	});

	it("returns false for a job outside the owner's scope", async () => {
		mockGetRenderControlJob.mockResolvedValue(null);

		await expect(cancelRenderJob("job-1", "other-user")).resolves.toBe(false);
		expect(mockUpdateJob).not.toHaveBeenCalled();
	});

	it("does not cancel a terminal job", async () => {
		mockGetRenderControlJob.mockResolvedValue(job("completed"));
		const cancel = vi.fn();

		await expect(
			cancelRenderJob("job-1", "user-1", {
				cancel,
			} as unknown as RenderBackend),
		).resolves.toBe(true);

		expect(cancel).not.toHaveBeenCalled();
		expect(mockUpdateJob).not.toHaveBeenCalled();
	});
});
