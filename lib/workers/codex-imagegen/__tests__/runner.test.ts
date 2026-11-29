import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { ImageHandoff } from "../handoff";
import { runCodexImageGeneration } from "../runner";

const handoff: ImageHandoff = {
	sourcePath: "C:\\Users\\ASUS\\.codex\\generated_images\\thread-1\\output.png",
	destination: "E:\\handoff\\output.png",
	bytes: 95,
	width: 8,
	height: 6,
	format: "png",
	sha256: "a".repeat(64),
};

type FakeChild = EventEmitter & {
	stdout: PassThrough;
	stderr: PassThrough;
	kill: ReturnType<typeof vi.fn> & ((signal?: NodeJS.Signals) => boolean);
};

const child = (): FakeChild => {
	const process = new EventEmitter() as FakeChild;
	process.stdout = new PassThrough();
	process.stderr = new PassThrough();
	process.kill = vi.fn(() => true) as FakeChild["kill"];
	return process;
};

const options = {
	cwd: "E:\\N8N_YOUTUBE\\SANDBOX\\OpenSlop",
	prompt: "A village at sunset",
	aspectRatio: "1:1",
	sourceRoot: "C:\\Users\\ASUS\\.codex\\generated_images",
	destination: "E:\\handoff\\output.png",
	timeoutMs: 1000,
};

describe("runCodexImageGeneration", () => {
	it("runs one JSONL Codex child and hands off the validated output", async () => {
		const process = child();
		const spawn = vi.fn(() => process);
		const handoffGeneratedImage = vi.fn().mockResolvedValue(handoff);

		const resultPromise = runCodexImageGeneration(options, {
			spawn,
			resolveCli: () => ({ nodePath: "node.exe", scriptPath: "codex.js" }),
			handoffGeneratedImage,
		});
		process.stdout.write(
			'{"type":"thread.started","thread_id":"thread-1"}\n' +
				'{"type":"item.completed","item":{"output_path":"C:\\\\reported.png"}}\n',
		);
		process.stdout.end();
		process.emit("close", 0);

		await expect(resultPromise).resolves.toMatchObject({
			...handoff,
			threadId: "thread-1",
			executionId: "thread-1",
		});
		expect(spawn).toHaveBeenCalledExactlyOnceWith(
			"node.exe",
			expect.arrayContaining(["exec", "--json", "image_generation"]),
			expect.objectContaining({ shell: false, cwd: options.cwd }),
		);
		expect(handoffGeneratedImage).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceRoot: options.sourceRoot,
				threadId: "thread-1",
				reportedPath: "C:\\reported.png",
				destination: options.destination,
			}),
		);
	});

	it("serializes jobs through one worker slot", async () => {
		const children: FakeChild[] = [];
		let active = 0;
		let maximum = 0;
		const spawn = vi.fn(() => {
			active += 1;
			maximum = Math.max(maximum, active);
			const process = child();
			children.push(process);
			queueMicrotask(() => {
				process.stdout.write(
					'{"type":"thread.started","thread_id":"thread-queue"}\n',
				);
				process.stdout.end();
				active -= 1;
				process.emit("close", 0);
			});
			return process;
		});
		const handoffGeneratedImage = vi.fn().mockResolvedValue(handoff);

		await Promise.all([
			runCodexImageGeneration(options, {
				spawn,
				resolveCli: () => ({ nodePath: "node.exe", scriptPath: "codex.js" }),
				handoffGeneratedImage,
			}),
			runCodexImageGeneration(options, {
				spawn,
				resolveCli: () => ({ nodePath: "node.exe", scriptPath: "codex.js" }),
				handoffGeneratedImage,
			}),
		]);

		expect(maximum).toBe(1);
		expect(children).toHaveLength(2);
	});

	it("kills a hung child on timeout and does not fall back", async () => {
		const process = child();
		const handoffGeneratedImage = vi.fn();

		await expect(
			runCodexImageGeneration(
				{ ...options, timeoutMs: 1 },
				{
					spawn: () => process,
					resolveCli: () => ({ nodePath: "node.exe", scriptPath: "codex.js" }),
					handoffGeneratedImage,
				},
			),
		).rejects.toThrow("timed out");
		expect(process.kill).toHaveBeenCalledWith("SIGTERM");
		expect(handoffGeneratedImage).not.toHaveBeenCalled();
	});

	it("kills the child when the caller aborts and does not fall back", async () => {
		const process = child();
		const controller = new AbortController();
		const handoffGeneratedImage = vi.fn();
		const resultPromise = runCodexImageGeneration(
			{ ...options, signal: controller.signal },
			{
				spawn: () => process,
				resolveCli: () => ({ nodePath: "node.exe", scriptPath: "codex.js" }),
				handoffGeneratedImage,
			},
		);

		controller.abort();

		await expect(resultPromise).rejects.toThrow("aborted");
		expect(process.kill).toHaveBeenCalledWith("SIGTERM");
		expect(handoffGeneratedImage).not.toHaveBeenCalled();
	});
});
