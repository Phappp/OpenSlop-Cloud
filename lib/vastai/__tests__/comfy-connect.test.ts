import { afterEach, expect, it, vi } from "vitest";
import { ComfyUiClient } from "../comfyui";

const client = new ComfyUiClient("http://localhost:8188");
const timeout = new TypeError("fetch failed", {
	cause: { code: "UND_ERR_CONNECT_TIMEOUT" },
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

it("recovers a pre-send connection timeout without following redirects", async () => {
	vi.useFakeTimers();
	const request = vi
		.fn()
		.mockRejectedValueOnce(timeout)
		.mockResolvedValue(Response.json({ prompt_id: "ok" }));
	vi.stubGlobal("fetch", request);
	const result = client.queuePrompt({});
	await vi.runAllTimersAsync();
	expect(await result).toEqual({ prompt_id: "ok" });
	expect(request).toHaveBeenCalledTimes(2);
	expect(request.mock.calls[0][1].redirect).toBe("error");
	expect(request.mock.calls[1][1]).toEqual(request.mock.calls[0][1]);
});

it("bounds repeated connect failures and identifies the endpoint", async () => {
	vi.useFakeTimers();
	const request = vi.fn().mockRejectedValue(timeout);
	vi.stubGlobal("fetch", request);
	const check = expect(client.objectInfo()).rejects.toThrow(
		"/object_info connection timed out after 3 attempts",
	);
	await vi.runAllTimersAsync();
	await check;
	expect(request).toHaveBeenCalledTimes(3);
});

it.each(["UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "ECONNRESET"])(
	"never replays ambiguous %s",
	async (code) => {
		const request = vi
			.fn()
			.mockRejectedValue(new TypeError("fetch failed", { cause: { code } }));
		vi.stubGlobal("fetch", request);
		await expect(client.queuePrompt({})).rejects.toThrow("fetch failed");
		expect(request).toHaveBeenCalledTimes(1);
	},
);

it("never resubmits a rejected workflow", async () => {
	const request = vi.fn().mockResolvedValue(Response.json({}, { status: 400 }));
	vi.stubGlobal("fetch", request);
	await expect(client.queuePrompt({})).rejects.toThrow("400");
	expect(request).toHaveBeenCalledTimes(1);
});
