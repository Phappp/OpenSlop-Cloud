import { describe, expect, it } from "vitest";
import { validatePasswordInput } from "../set-local-password.mjs";

describe("validatePasswordInput", () => {
	it("rejects passwords shorter than eight characters", () => {
		const error = validatePasswordInput("short", "short");

		expect(error).toBe("Password must be at least 8 characters.");
		expect(error).not.toContain("short");
	});

	it("rejects a confirmation mismatch without including either password", () => {
		const password = "correct-horse";
		const confirmation = "different-horse";
		const error = validatePasswordInput(password, confirmation);

		expect(error).toBe("Passwords do not match.");
		expect(error).not.toContain(password);
		expect(error).not.toContain(confirmation);
	});

	it("accepts matching passwords that meet the minimum length", () => {
		expect(validatePasswordInput("correct-horse", "correct-horse")).toBeNull();
	});
});
