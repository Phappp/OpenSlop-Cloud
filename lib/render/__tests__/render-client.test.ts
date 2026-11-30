import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiJson, UnreachableError } from "@/lib/clients/http";
import { RenderHandle, RenderProgress } from "../render-api";
import { runRender, type RenderUpdate } from "../render-client";

vi.mock("@/lib/clients/http", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/clients/http")>()),
	apiJson: vi.fn(),
}));

const apiJsonMock = vi.mocked(apiJson);

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const HANDLE = { renderId: "r1", bucketName: "job" };

/** Drains the generator while letting the poll delay elapse between yields. */
async function collect(
	updates: AsyncGenerator<RenderUpdate>,
): Promise<RenderUpdate[]> {
	const seen: RenderUpdate[] = [];
	const settled = (async () => {
		for await (const update of updates) seen.push(update);
	})().then(
		() => null,
		(err: unknown) => err,
	);
	await vi.runAllTimersAsync();
	const failure = await settled;
	if (failure) throw failure;
	return seen;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("runRender", () => {
	it("submits the project, then polls until the output is ready", async () => {
		apiJsonMock
			.mockResolvedValueOnce(HANDLE)
			.mockResolvedValueOnce({ type: "progress", progress: 0.4 })
			.mockResolvedValueOnce({ type: "done", url: "/out.mp4", size: 1024 });

		const seen = await collect(runRender(PROJECT_ID, "720p"));

		expect(seen).toEqual([
			{ status: "rendering", progress: 0 },
			{ status: "rendering", progress: 0.4 },
			{ status: "done", url: "/out.mp4", size: 1024 },
		]);
		expect(apiJsonMock).toHaveBeenNthCalledWith(
			1,
			"/api/render",
			RenderHandle,
			{ method: "POST", body: { projectId: PROJECT_ID, resolution: "720p" } },
		);
		expect(apiJsonMock).toHaveBeenNthCalledWith(
			2,
			"/api/render/progress",
			RenderProgress,
			{ method: "POST", body: HANDLE },
		);
	});

	it("keeps polling when a progress request never reaches the server", async () => {
		apiJsonMock
			.mockResolvedValueOnce(HANDLE)
			.mockRejectedValueOnce(new UnreachableError(new TypeError()))
			.mockResolvedValueOnce({ type: "done", url: "/out.mp4", size: 1024 });

		const seen = await collect(runRender(PROJECT_ID, "1080p"));

		expect(seen.at(-1)).toEqual({
			status: "done",
			url: "/out.mp4",
			size: 1024,
		});
		expect(apiJsonMock).toHaveBeenCalledTimes(3);
	});

	it("gives up when the server stays unreachable", async () => {
		apiJsonMock
			.mockResolvedValueOnce(HANDLE)
			.mockRejectedValue(new UnreachableError(new TypeError()));

		await expect(collect(runRender(PROJECT_ID, "1080p"))).rejects.toThrow(
			UnreachableError,
		);
	});

	it("stops polling once the render is done", async () => {
		apiJsonMock
			.mockResolvedValueOnce(HANDLE)
			.mockResolvedValueOnce({ type: "done", url: "/out.mp4", size: 1 });

		await collect(runRender(PROJECT_ID, "1080p"));

		expect(apiJsonMock).toHaveBeenCalledTimes(2);
	});

	it("throws the upstream message when the render fails", async () => {
		apiJsonMock
			.mockResolvedValueOnce(HANDLE)
			.mockResolvedValueOnce({ type: "error", message: "Render failed" });

		await expect(collect(runRender(PROJECT_ID, "1080p"))).rejects.toThrow(
			"Render failed",
		);
	});

	it("propagates a failure to start the render", async () => {
		apiJsonMock.mockRejectedValueOnce(new Error("Unauthorized"));

		await expect(collect(runRender(PROJECT_ID, "1080p"))).rejects.toThrow(
			"Unauthorized",
		);
	});
});
