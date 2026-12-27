import { describe, expect, it } from "vitest";
import { resolveComfyUiEndpoint } from "../worker-manager";

describe("Vast.ai worker endpoint", () => {
	it("resolves the mapped ComfyUI port without trusting a static URL", () => {
		expect(
			resolveComfyUiEndpoint({
				public_ipaddr: "203.0.113.10",
				ports: { "8188/tcp": [{ HostPort: 32188 }] },
			}),
		).toBe("http://203.0.113.10:32188");
	});

	it("uses the direct port only when the mapped port is absent", () => {
		expect(
			resolveComfyUiEndpoint({
				public_ipaddr: "203.0.113.11",
				direct_port_start: 8188,
			}),
		).toBe("http://203.0.113.11:8188");
	});

	it("fails closed when the worker has no public endpoint", () => {
		expect(resolveComfyUiEndpoint({ id: 123 })).toBeNull();
	});
});
