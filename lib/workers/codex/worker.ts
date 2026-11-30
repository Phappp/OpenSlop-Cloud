import { spawn as spawnProcess } from "node:child_process";
import type { Readable } from "node:stream";
import path from "node:path";
import {
	buildCodexTextExecArgs,
	codexWorkerEnvironment,
	resolveCodexCli,
	type CodexCli,
} from "@/lib/workers/codex-imagegen/cli";
import {
	runCodexImageGeneration,
	type CodexImageRunOptions,
	type CodexImageRunResult,
} from "@/lib/workers/codex-imagegen/runner";
import { runExclusiveHeavyJob } from "@/lib/workers/resource-policy";

export const CODEX_WORKER_OPERATIONS = ["text", "image"] as const;
export type CodexWorkerOperation = (typeof CODEX_WORKER_OPERATIONS)[number];

/** This context is created by the authenticated server, never by model text. */
export type CodexJobScope = Readonly<{
	jobId: string;
	userId: string;
	projectId: string;
}>;

export type CodexWorkerRequest = {
	operation: CodexWorkerOperation;
	job: CodexJobScope;
	cwd: string;
	prompt: string;
	timeoutMs?: number;
	signal?: AbortSignal;
	sourceRoot?: string;
	destination?: string;
	aspectRatio?: string;
};

export type CodexTextWorkerResult = {
	operation: "text";
	threadId: string;
	executionId: string;
	text: string;
	warnings: string[];
};

export type CodexWorkerResult =
	| CodexTextWorkerResult
	| (CodexImageRunResult & { operation: "image" });

type CodexChild = {
	stdout: Readable | null;
	stderr: Readable | null;
	kill(signal?: NodeJS.Signals): boolean;
	on(event: "error", listener: (error: Error) => void): CodexChild;
	on(event: "close", listener: (code: number | null) => void): CodexChild;
};

type Spawn = (
	file: string,
	args: string[],
	options: {
		cwd: string;
		env: NodeJS.ProcessEnv;
		shell: false;
		windowsHide: boolean;
		stdio: ["ignore", "pipe", "pipe"];
	},
) => CodexChild;

export type CodexWorkerDependencies = {
	spawn?: Spawn;
	resolveCli?: () => CodexCli;
	runImage?: (options: CodexImageRunOptions) => Promise<CodexImageRunResult>;
};

const MAX_TEXT_BYTES = 128 * 1024;
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

/** Keep the application-owned job boundary explicit and fail closed. */
export function assertCodexJobScope(scope: CodexJobScope): void {
	for (const [name, value] of Object.entries(scope)) {
		if (!value || typeof value !== "string" || value.length > 256)
			throw new Error(`Codex job scope is missing a valid ${name}`);
	}
}

/** Ownership is checked against server-authenticated values, never prompt input. */
export function assertCodexJobAccess(input: {
	authenticatedUserId: string;
	jobUserId: string;
	selectedProjectId: string;
	jobProjectId: string;
}): void {
	if (input.authenticatedUserId !== input.jobUserId)
		throw new Error("Codex job is not owned by the authenticated user");
	if (input.selectedProjectId !== input.jobProjectId)
		throw new Error("Codex job is outside the selected project");
}

const terminateChild = (child: CodexChild): void => {
	child.kill("SIGTERM");
	const escalation = setTimeout(() => child.kill("SIGKILL"), 1_000);
	escalation.unref();
};

const lineReader = (
	stream: Readable | null,
	onLine: (line: string) => void,
): (() => void) => {
	if (!stream) return () => undefined;
	let buffer = "";
	stream.setEncoding("utf8");
	stream.on("data", (chunk: string) => {
		buffer += chunk;
		const lines = buffer.split(/\r?\n/);
		buffer = lines.pop() ?? "";
		for (const line of lines) if (line.trim()) onLine(line);
	});
	return () => {
		if (buffer.trim()) onLine(buffer);
	};
};

const readTextEvent = (event: Record<string, unknown>): string | undefined => {
	if (event.type === "message" && typeof event.text === "string")
		return event.text;
	const item = event.item;
	if (!item || typeof item !== "object") return undefined;
	const record = item as Record<string, unknown>;
	return record.type === "agent_message" && typeof record.text === "string"
		? record.text
		: undefined;
};

async function runTextOnce(
	request: CodexWorkerRequest,
	dependencies: CodexWorkerDependencies,
): Promise<CodexTextWorkerResult> {
	if (request.signal?.aborted) throw new Error("Codex text worker was aborted");
	const cli = (dependencies.resolveCli ?? resolveCodexCli)();
	const spawn = dependencies.spawn ?? (spawnProcess as unknown as Spawn);
	const child = spawn(
		cli.nodePath,
		[
			cli.scriptPath,
			...buildCodexTextExecArgs({ cwd: request.cwd, prompt: request.prompt }),
		],
		{
			cwd: request.cwd,
			env: codexWorkerEnvironment(),
			shell: false,
			windowsHide: true,
			stdio: ["ignore", "pipe", "pipe"],
		},
	);

	let threadId: string | undefined;
	let executionId: string | undefined;
	let text = "";
	let stderrSeen = false;
	let parseError: Error | undefined;
	const finishStdout = lineReader(child.stdout, (line) => {
		try {
			const parsed = JSON.parse(line) as Record<string, unknown>;
			if (
				parsed.type === "thread.started" &&
				typeof parsed.thread_id === "string"
			)
				threadId = parsed.thread_id;
			if (typeof parsed.execution_id === "string")
				executionId = parsed.execution_id;
			const message = readTextEvent(parsed);
			if (message) {
				text += message;
				if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES)
					throw new Error("Codex text worker response exceeded the size limit");
			}
		} catch (error) {
			if (error instanceof Error && error.message.includes("size limit"))
				parseError = error;
			// Non-JSON diagnostics are deliberately ignored; only the JSON contract is trusted.
		}
	});
	child.stderr?.on("data", () => {
		stderrSeen = true;
	});

	const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	return new Promise<CodexTextWorkerResult>((resolve, reject) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			terminateChild(child);
			reject(new Error(`Codex text worker timed out after ${timeoutMs}ms`));
		}, timeoutMs);
		const abort = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			request.signal?.removeEventListener("abort", abort);
			terminateChild(child);
			reject(new Error("Codex text worker was aborted"));
		};
		request.signal?.addEventListener("abort", abort, { once: true });
		const settle = (callback: () => void) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			request.signal?.removeEventListener("abort", abort);
			callback();
		};
		child.on("error", (error) =>
			settle(() =>
				reject(
					new Error("Codex CLI process could not start", { cause: error }),
				),
			),
		);
		child.on("close", (code) => {
			finishStdout();
			settle(() => {
				if (parseError) {
					reject(parseError);
					return;
				}
				if (code !== 0) {
					reject(new Error("Codex CLI text worker failed"));
					return;
				}
				if (!threadId || !text) {
					reject(new Error("Codex CLI returned a malformed text response"));
					return;
				}
				resolve({
					operation: "text",
					threadId,
					executionId: executionId ?? threadId,
					text,
					warnings: stderrSeen ? ["Codex CLI emitted stderr"] : [],
				});
			});
		});
	});
}

export function runCodexWorker(
	request: CodexWorkerRequest,
	dependencies: CodexWorkerDependencies = {},
): Promise<CodexWorkerResult> {
	assertCodexJobScope(request.job);
	if (!path.isAbsolute(request.cwd))
		throw new Error("Codex worker cwd must be an absolute application path");
	if (request.operation === "image") {
		if (!request.sourceRoot || !request.destination)
			throw new Error(
				"Codex image worker requires a validated output boundary",
			);
		const runImage = dependencies.runImage ?? runCodexImageGeneration;
		return runImage({
			cwd: request.cwd,
			prompt: request.prompt,
			timeoutMs: request.timeoutMs,
			signal: request.signal,
			sourceRoot: request.sourceRoot,
			destination: request.destination,
			...(request.aspectRatio && { aspectRatio: request.aspectRatio }),
		}).then((result) => ({ ...result, operation: "image" as const }));
	}
	return runExclusiveHeavyJob(() => runTextOnce(request, dependencies));
}
