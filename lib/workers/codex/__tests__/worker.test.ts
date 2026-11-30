import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
	assertCodexJobAccess,
	runCodexWorker,
	type CodexWorkerDependencies,
} from "../worker";

const scope = {
	jobId: "job-1",
	userId: "user-1",
	projectId: "project-1",
} as const;

class FakeChild {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly kill = vi.fn(() => true);
	errorListener: ((error: Error) => void) | undefined;
	closeListener: ((code: number | null) => void) | undefined;

	on(event: "error", listener: (error: Error) => void): this;
	on(event: "close", listener: (code: number | null) => void): this;
	on(
		event: "error" | "close",
		listener: ((error: Error) => void) | ((code: number | null) => void),
	): this {
		if (event === "error")
			this.errorListener = listener as (error: Error) => void;
		else this.closeListener = listener as (code: number | null) => void;
		return this;
	}
}

function dependenciesFor(fakeChild: FakeChild): CodexWorkerDependencies {
	return {
		spawn: vi.fn(() => fakeChild) as never,
		resolveCli: () => ({ nodePath: "node", scriptPath: "codex.js" }),
	};
}

describe("Codex worker boundary", () => {
	it("rejects cross-user and cross-project access", () => {
		expect(() =>
			assertCodexJobAccess({
				authenticatedUserId: "other-user",
				jobUserId: "user-1",
				selectedProjectId: "project-1",
				jobProjectId: "project-1",
			}),
		).toThrow("not owned");
		expect(() =>
			assertCodexJobAccess({
				authenticatedUserId: "user-1",
				jobUserId: "user-1",
				selectedProjectId: "other-project",
				jobProjectId: "project-1",
			}),
		).toThrow("selected project");
	});

	it("runs a bounded read-only text turn through the JSONL CLI", async () => {
		const fakeProcess = new FakeChild();
		const promise = runCodexWorker(
			{
				operation: "text",
				job: scope,
				cwd: globalThis.process.cwd(),
				prompt: "Summarize",
			},
			dependenciesFor(fakeProcess),
		);
		fakeProcess.stdout.write(
			'{"type":"thread.started","thread_id":"thread-1"}\n' +
				'{"type":"item.completed","item":{"type":"agent_message","text":"safe summary"}}\n',
		);
		fakeProcess.stdout.end();
		fakeProcess.closeListener?.(0);
		await expect(promise).resolves.toMatchObject({
			operation: "text",
			threadId: "thread-1",
			text: "safe summary",
		});
	});

	it("fails malformed output and cleans up on cancellation", async () => {
		const malformed = new FakeChild();
		const malformedPromise = runCodexWorker(
			{
				operation: "text",
				job: scope,
				cwd: globalThis.process.cwd(),
				prompt: "Summarize",
			},
			dependenciesFor(malformed),
		);
		malformed.stdout.write("not-json\n");
		malformed.stdout.end();
		malformed.closeListener?.(0);
		await expect(malformedPromise).rejects.toThrow("malformed");

		const cancelled = new FakeChild();
		const controller = new AbortController();
		const cancelledPromise = runCodexWorker(
			{
				operation: "text",
				job: scope,
				cwd: globalThis.process.cwd(),
				prompt: "Summarize",
				signal: controller.signal,
			},
			dependenciesFor(cancelled),
		);
		controller.abort();
		await expect(cancelledPromise).rejects.toThrow("aborted");
		expect(cancelled.kill).toHaveBeenCalledWith("SIGTERM");
	});

	it("times out a hung child without retrying", async () => {
		const hung = new FakeChild();
		await expect(
			runCodexWorker(
				{
					operation: "text",
					job: scope,
					cwd: globalThis.process.cwd(),
					prompt: "Summarize",
					timeoutMs: 1,
				},
				dependenciesFor(hung),
			),
		).rejects.toThrow("timed out");
		expect(hung.kill).toHaveBeenCalledWith("SIGTERM");
	});

	it("keeps image work behind the validated worker boundary", async () => {
		const runImage = vi.fn().mockResolvedValue({
			sourcePath: "/safe/source.png",
			destination: "/safe/output.png",
			bytes: 10,
			width: 8,
			height: 6,
			format: "png",
			sha256: "a".repeat(64),
			threadId: "thread-1",
			executionId: "execution-1",
			warnings: [],
		});
		await expect(
			runCodexWorker(
				{
					operation: "image",
					job: scope,
					cwd: globalThis.process.cwd(),
					prompt: "Generate",
					sourceRoot: "/safe/generated",
					destination: "/safe/output.png",
				},
				{ runImage },
			),
		).resolves.toMatchObject({ operation: "image", threadId: "thread-1" });
		expect(runImage).toHaveBeenCalledOnce();
	});
});
