import { describe, expect, it, vi } from "vitest";
import type { BundleResponse } from "../asset-bundle";
import type { RenderBackend } from "@/lib/render/render-api";
import type { RenderLayout } from "@/lib/render/types";
import { processRenderJob, type RenderJob } from "../render-job";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const LAYOUT = {
	series: [{}],
	totalDurationSec: 3,
	fps: 24,
	width: 1920,
	height: 1080,
} as RenderLayout;
const BACKEND_HANDLE = { renderId: "render-1", bucketName: "local" } as const;
const BUNDLE: BundleResponse = {
	id: "bundle-1",
	type: "video",
	provider: "remotion",
	result: { video: "output.mp4" },
	metadata: { bytes: 1234, durationSec: 3 },
};

function job(overrides: Partial<RenderJob> = {}): RenderJob {
	return {
		id: "job-1",
		user_id: "user-1",
		project_id: PROJECT_ID,
		connector_type: "render",
		status: "pending",
		request: { projectId: PROJECT_ID, resolution: "720p" },
		result: null,
		metadata: {},
		error: null,
		cost_usd: null,
		created_at: new Date().toISOString(),
		updated_at: new Date().toISOString(),
		...overrides,
	};
}

function deps() {
	const backend: RenderBackend = {
		start: vi.fn().mockResolvedValue(BACKEND_HANDLE),
		progress: vi.fn(),
	};
	const loadLayout = vi.fn().mockResolvedValue(LAYOUT);
	const uploadBundle = vi.fn().mockResolvedValue(BUNDLE);
	return { backend, loadLayout, uploadBundle };
}

describe("processRenderJob", () => {
	it("loads the owner project and starts a server-controlled render", async () => {
		const dependencies = deps();

		const outcome = await processRenderJob(job(), dependencies);

		expect(dependencies.loadLayout).toHaveBeenCalledExactlyOnceWith(
			"user-1",
			PROJECT_ID,
		);
		expect(dependencies.backend.start).toHaveBeenCalledExactlyOnceWith({
			inputProps: LAYOUT,
			resolution: "720p",
		});
		expect(outcome).toEqual({
			kind: "pending",
			metadata: {
				backendHandle: BACKEND_HANDLE,
				progress: 0,
				durationSec: 3,
			},
		});
	});

	it("rejects a job whose request attempts to switch projects", async () => {
		const dependencies = deps();

		await expect(
			processRenderJob(
				job({
					request: {
						projectId: "22222222-2222-4222-8222-222222222222",
						resolution: "720p",
					},
				}),
				dependencies,
			),
		).rejects.toThrow("project scope");
		expect(dependencies.loadLayout).not.toHaveBeenCalled();
	});

	it("checkpoints renderer progress for a later queue delivery", async () => {
		const dependencies = deps();
		vi.mocked(dependencies.backend.progress).mockResolvedValue({
			type: "progress",
			progress: 0.42,
		});

		await expect(
			processRenderJob(
				job({ metadata: { backendHandle: BACKEND_HANDLE, durationSec: 3 } }),
				dependencies,
			),
		).resolves.toEqual({
			kind: "pending",
			metadata: {
				backendHandle: BACKEND_HANDLE,
				durationSec: 3,
				progress: 0.42,
			},
		});
	});

	it("validates and stores the finished MP4 as a project-scoped asset", async () => {
		const dependencies = deps();
		vi.mocked(dependencies.backend.progress).mockResolvedValue({
			type: "done",
			url: "memory://render-1/output.mp4",
			size: 1234,
			durationSec: 3,
		});

		await expect(
			processRenderJob(
				job({ metadata: { backendHandle: BACKEND_HANDLE, durationSec: 3 } }),
				dependencies,
			),
		).resolves.toEqual({
			kind: "completed",
			result: BUNDLE,
			costUsd: 0,
			metadata: {
				backendHandle: BACKEND_HANDLE,
				durationSec: 3,
				progress: 1,
				outputBytes: 1234,
			},
		});
		expect(dependencies.uploadBundle).toHaveBeenCalledExactlyOnceWith({
			jobId: "job-1",
			url: "memory://render-1/output.mp4",
			size: 1234,
			durationSec: 3,
		});
	});
});
