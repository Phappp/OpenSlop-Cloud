import { describe, expect, it } from "vitest";
import { buildCodexExecArgs, buildCodexTextExecArgs } from "../cli";

describe("buildCodexExecArgs", () => {
	it("uses the JSON Codex exec contract with image_generation enabled", () => {
		const args = buildCodexExecArgs({
			cwd: "E:\\N8N_YOUTUBE\\SANDBOX\\OpenSlop",
			prompt: "Create a village at sunset",
		});

		expect(args).toEqual([
			"exec",
			"--json",
			"--skip-git-repo-check",
			"--sandbox",
			"workspace-write",
			"--cd",
			"E:\\N8N_YOUTUBE\\SANDBOX\\OpenSlop",
			"--enable",
			"image_generation",
			"Create a village at sunset",
		]);
	});

	it("keeps the user prompt as one final argument", () => {
		const prompt = "A prompt with --enable fake_flag and spaces";
		const args = buildCodexExecArgs({ cwd: "C:\\work", prompt });

		expect(args.at(-1)).toBe(prompt);
		expect(args.filter((arg) => arg === "image_generation")).toHaveLength(1);
		expect(args).not.toContain("--shell");
	});
});

describe("buildCodexTextExecArgs", () => {
	it("keeps text turns read-only and does not enable image generation", () => {
		expect(
			buildCodexTextExecArgs({ cwd: "C:\\work", prompt: "Summarize" }),
		).toEqual([
			"exec",
			"--json",
			"--skip-git-repo-check",
			"--sandbox",
			"read-only",
			"--cd",
			"C:\\work",
			"Summarize",
		]);
	});
});
