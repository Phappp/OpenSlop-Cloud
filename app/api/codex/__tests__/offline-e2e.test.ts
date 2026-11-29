import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
	jobs: new Map<string, Record<string, unknown>>(),
	nextId: 0,
	process: undefined as ((jobId: string) => Promise<unknown>) | undefined,
	queued: [] as string[],
}));

vi.mock("@/lib/api/auth", () => ({
	getUser: async () => ({ id: "offline-user" }),
}));
vi.mock("@/lib/api/projects", () => ({
	ownsProject: async () => true,
}));
vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/lib/api/jobs", () => ({
	createJob: async (input: {
		userId: string;
		projectId?: string;
		connectorType: string;
		request: Record<string, unknown>;
	}) => {
		const id = `offline-job-${++state.nextId}`;
		state.jobs.set(id, {
			id,
			user_id: input.userId,
			project_id: input.projectId ?? null,
			connector_type: input.connectorType,
			request: input.request,
			status: "pending",
			metadata: {},
			created_at: new Date().toISOString(),
		});
		return { id };
	},
	loadJobForProcessing: async (id: string) => state.jobs.get(id) ?? null,
	claimJob: async (id: string) => {
		const job = state.jobs.get(id);
		if (!job || job.status !== "pending") return false;
		job.status = "processing";
		return true;
	},
	updateJob: async (id: string, patch: Record<string, unknown>) => {
		const job = state.jobs.get(id);
		if (!job) throw new Error(`Missing offline job ${id}`);
		Object.assign(job, patch);
	},
}));
vi.mock("@/lib/api/job-handlers", () => ({
	getJobHandler: () => ({
		process: async () => ({
			kind: "completed",
			costUsd: 0,
			result: {
				id: "offline-bundle",
				type: "image",
				provider: "codex",
				result: { image: "output.png" },
			},
			metadata: {
				provider: "codex",
				threadId: "offline-thread",
				executionId: "offline-execution",
			},
		}),
	}),
}));
vi.mock("@/lib/api/job-queue", () => ({
	enqueueJob: async (id: string) => {
		state.queued.push(id);
		await state.process?.(id);
	},
}));

const { POST } = await import("@/app/api/codex/image/route");
const { processQueuedJob } = await import("@/lib/api/process-job");

describe("offline Codex image route E2E", () => {
	beforeEach(() => {
		state.jobs.clear();
		state.nextId = 0;
		state.queued.length = 0;
		state.process = processQueuedJob;
	});

	it("persists, delivers, and completes a project-scoped Codex job without the live worker", async () => {
		const response = await POST(
			new NextRequest("http://localhost:3001/api/codex/image", {
				method: "POST",
				body: JSON.stringify({
					prompt: "a village at sunset",
					projectId: "00000000-0000-4000-8000-000000000000",
					provider: "codex",
					model: "Codex ImageGen",
					resolution: "1152p",
				}),
			}),
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			jobId: "offline-job-1",
			status: "pending",
		});
		expect(state.queued).toEqual(["offline-job-1"]);
		expect(state.jobs.get("offline-job-1")).toMatchObject({
			status: "completed",
			project_id: "00000000-0000-4000-8000-000000000000",
			metadata: {
				provider: "codex",
				threadId: "offline-thread",
				executionId: "offline-execution",
			},
		});
	});
});
