import { afterEach, describe, expect, it, vi } from "vitest";
import { ComfyUiError } from "../comfyui";
import { ComfyWrapperClient } from "../comfy-wrapper";

describe("ComfyUI wrapper transport", () => {
	afterEach(() => vi.restoreAllMocks());

	it("submits an API-format workflow through generate/sync", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ id: "job-1", status: "completed" }), {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		);
		const client = new ComfyWrapperClient("http://comfy-wrapper");

		await expect(
			client.generateSync(
				{ "9": { class_type: "SaveImage", inputs: {} } },
				{
					requestId: "job-1",
				},
			),
		).resolves.toMatchObject({ id: "job-1", status: "completed" });
		const [, init] = fetchMock.mock.calls[0];
		expect(fetchMock.mock.calls[0][0]).toBe(
			"http://comfy-wrapper/generate/sync",
		);
		expect(JSON.parse(String(init?.body))).toMatchObject({
			input: { request_id: "job-1" },
		});
	});

	it("surfaces non-2xx wrapper responses without hiding the status", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("backend unavailable", { status: 503 }),
		);
		await expect(
			new ComfyWrapperClient("http://comfy-wrapper").health(),
		).rejects.toEqual(
			expect.objectContaining<Partial<ComfyUiError>>({ status: 503 }),
		);
	});
});
