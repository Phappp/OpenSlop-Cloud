import { NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

const mockReadCodexStatus = vi.fn();
vi.mock("@/lib/workers/codex-imagegen/status", () => ({
	readCodexStatus: (...args: unknown[]) => mockReadCodexStatus(...args),
}));
vi.mock("@/lib/api/with-auth", () => ({
	withSession: vi.fn(
		(_label: string, run: (user: unknown) => Promise<Response>) =>
			run({ id: "user-1" }),
	),
}));

const { GET } = await import("../status/route");

describe("GET /api/codex/status", () => {
	it("returns a non-generating local capability probe", async () => {
		mockReadCodexStatus.mockResolvedValue({
			installed: true,
			version: "0.164.0",
			authenticated: true,
			imageGeneration: true,
		});

		const response = await GET();

		expect(response).toBeInstanceOf(NextResponse);
		expect(await response.json()).toEqual({
			installed: true,
			version: "0.164.0",
			authenticated: true,
			imageGeneration: true,
			worker: {
				available: true,
				maxConcurrency: 1,
				executionMode: "authenticated-codex-cli",
			},
		});
		expect(mockReadCodexStatus).toHaveBeenCalledExactlyOnceWith();
	});
});
