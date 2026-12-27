import { describe, expect, it } from "vitest";
import { chooseSupportedMotionTier, fallbackChain } from "../motion-tier";

describe("cinematic v2 motion tier selection", () => {
	it("keeps CPU Lite off I2V and reports the fallback", () => {
		const result = chooseSupportedMotionTier({
			requested: "A4",
			profile: "cpu-lite",
			i2vEnabled: false,
		});
		expect(result.selected).toBe("A1");
		expect(result.warnings.join(" ")).toContain("A4");
		expect(result.reviewRequired).toBe(true);
	});

	it("allows a budgeted A4 only for an important motion event", () => {
		const result = chooseSupportedMotionTier({
			requested: "A4",
			profile: "cinematic-high",
			i2vEnabled: true,
			importance: 0.9,
			motionNeed: 0.9,
			maxI2vShots: 1,
			maxI2vSeconds: 5,
		});
		expect(result.selected).toBe("A4");
		expect(result.warnings).toEqual([]);
	});

	it("provides an explicit fallback chain", () => {
		expect(fallbackChain("A2")).toEqual(["A2", "A1", "A0"]);
	});
});
