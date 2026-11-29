import { beforeEach, describe, expect, it, vi } from "vitest";
import { isLocalMode, localBucket, localObjectUrl } from "../local-mode";

describe("local mode runtime configuration", () => {
	beforeEach(() => vi.unstubAllEnvs());

	it("reads the server-only runtime names", () => {
		vi.stubEnv("OPENSLOP_RUNTIME_LOCAL_MODE", "1");
		vi.stubEnv("OPENSLOP_RUNTIME_LOCAL_BUCKET", "runtime-bucket");
		vi.stubEnv("OPENSLOP_RUNTIME_BLOB_URL", "http://127.0.0.1:55101/blob");

		expect(isLocalMode()).toBe(true);
		expect(localBucket()).toBe("runtime-bucket");
		expect(localObjectUrl("assets/a.png")).toBe(
			"http://127.0.0.1:55101/blob/assets/a.png",
		);
	});
});
