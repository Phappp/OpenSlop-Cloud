import { PassThrough } from "node:stream";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeFileSync, unlinkSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { runMossTts } from "../runner";

const testDestination = path.join(tmpdir(), "openslop-moss-runner-test.wav");
const testData = Buffer.from("RIFFxxxxWAVE");
writeFileSync(testDestination, testData);
const fakeResult = {
	status: "PASS",
	destination: testDestination,
	bytes: testData.length,
	sha256: createHash("sha256").update(testData).digest("hex"),
	durationSeconds: 1.2,
	sampleRate: 48000,
	channels: 2,
	frameCount: 30,
	generationHitFrameLimit: false,
	eosDetected: true,
	textChunks: ["Hello"],
	preparedTexts: ["Hello"],
	warnings: [],
};

function childThatReturns(result: object) {
	const stdin = new PassThrough();
	const stdout = new PassThrough();
	const stderr = new PassThrough();
	const kill = vi.fn(() => true);
	const child = {
		stdin,
		stdout,
		stderr,
		kill,
		on(event: string, listener: (...args: unknown[]) => void) {
			if (event === "close") {
				queueMicrotask(() => {
					stdout.write(`${JSON.stringify(result)}\n`);
					stdout.end();
					stderr.end();
					listener(0);
				});
			}
			return child;
		},
	};
	return { child, kill, stdin };
}

const options = {
	text: "Hello",
	voice: "Ava",
	modelDir: path.join(tmpdir(), "openslop-moss-models"),
	sourceDir: path.join(tmpdir(), "openslop-moss-source"),
	destination: testDestination,
	timeoutMs: 500,
};

describe("runMossTts", () => {
	it("uses a non-shell Python worker and validates its JSON result", async () => {
		const { child, stdin } = childThatReturns(fakeResult);
		const spawn = vi.fn(() => child as never);

		const result = await runMossTts(options, {
			spawn,
			python: "python3",
			worker: "scripts/moss_tts_worker.py",
		});

		expect(result).toMatchObject({
			bytes: testData.length,
			sha256: fakeResult.sha256,
			eosDetected: true,
		});
		expect(spawn).toHaveBeenCalledWith(
			"python3",
			["scripts/moss_tts_worker.py", "--request-stdin"],
			expect.objectContaining({
				shell: false,
				stdio: ["pipe", "pipe", "pipe"],
			}),
		);
		expect(JSON.parse(String(stdin.read()))).toMatchObject({
			text: "Hello",
			voice: "Ava",
			modelDir: options.modelDir,
		});
	});

	it("terminates the child when the timeout expires", async () => {
		const stdin = new PassThrough();
		const stdout = new PassThrough();
		const stderr = new PassThrough();
		const kill = vi.fn(() => true);
		const child = {
			stdin,
			stdout,
			stderr,
			kill,
			on: () => child,
		};

		await expect(
			runMossTts({ ...options, timeoutMs: 1 }, { spawn: () => child as never }),
		).rejects.toThrow("timed out");
		expect(kill).toHaveBeenCalledWith("SIGTERM");
	});

	it("terminates the child when the caller aborts", async () => {
		const controller = new AbortController();
		const stdin = new PassThrough();
		const stdout = new PassThrough();
		const stderr = new PassThrough();
		const kill = vi.fn(() => true);
		const child = {
			stdin,
			stdout,
			stderr,
			kill,
			on: () => child,
		};
		const pending = runMossTts(
			{ ...options, signal: controller.signal },
			{ spawn: () => child as never },
		);
		controller.abort();
		await expect(pending).rejects.toThrow("aborted");
		expect(kill).toHaveBeenCalledWith("SIGTERM");
	});
});

afterAll(() => unlinkSync(testDestination));
