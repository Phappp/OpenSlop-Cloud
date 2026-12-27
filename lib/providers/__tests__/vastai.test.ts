import { describe, expect, it } from "vitest";
import { VastAiImage } from "../image/vastai";

describe("VastAiImage model compatibility", () => {
	it("accepts the catalog label used by persisted project elements", () => {
		expect(() => new VastAiImage("FLUX.2 Klein 4B Distilled")).not.toThrow();
	});

	it("accepts the pinned vendor model id", () => {
		expect(
			() => new VastAiImage("black-forest-labs/FLUX.2-klein-4B"),
		).not.toThrow();
	});

	it("rejects unrelated models", () => {
		expect(() => new VastAiImage("flux-base")).toThrow(
			/Unsupported Vast\.ai image model/,
		);
	});
});
