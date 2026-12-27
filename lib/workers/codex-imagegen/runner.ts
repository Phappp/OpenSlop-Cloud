import { spawn as spawnProcess } from "node:child_process";
import type { Readable } from "node:stream";
import {
	buildCodexExecArgs,
	codexWorkerEnvironment,
	resolveCodexCli,
	type CodexCli,
} from "./cli";
import {
	handoffGeneratedImage as defaultHandoffGeneratedImage,
	type ImageHandoff,
	type ImageHandoffOptions,
} from "./handoff";
import { buildImageGenerationPrompt } from "./prompt";
import { runExclusiveHeavyJob } from "../resource-policy";

export type CodexImageRunOptions = {
	cwd: string;
	prompt: string;
	aspectRatio?: string;
	generationMode?: "single" | "contact-sheet";
	panelCount?: number;
	panelRows?: number;
	panelColumns?: number;
	sourceRoot: string;
	destination: string;
	timeoutMs?: number;
	signal?: AbortSignal;
};

export type CodexImageRunResult = ImageHandoff & {
	threadId: string;
	executionId: string;
	warnings: string[];
};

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

type Handoff = (options: ImageHandoffOptions) => Promise<ImageHandoff>;

export type CodexRunnerDependencies = {
	spawn?: Spawn;
	resolveCli?: () => CodexCli;
	handoffGeneratedImage?: Handoff;
};

const IMAGE_EXTENSIONS = /\.(?:png|jpe?g|webp)$/i;
const REPORT_PATH_KEYS = new Set(["path", "file", "filename", "output_path"]);

const reportedPathIn = (value: unknown, key?: string): string | undefined => {
	if (
		typeof value === "string" &&
		key &&
		REPORT_PATH_KEYS.has(key) &&
		IMAGE_EXTENSIONS.test(value)
	) {
		return value;
	}
	if (!value || typeof value !== "object") return undefined;
	for (const [childKey, childValue] of Object.entries(value)) {
		const found = reportedPathIn(childValue, childKey);
		if (found) return found;
	}
	return undefined;
};

const jsonLine = (
	line: string,
	onEvent: (event: Record<string, unknown>) => void,
): void => {
	try {
		const parsed: unknown = JSON.parse(line);
		if (parsed && typeof parsed === "object")
			onEvent(parsed as Record<string, unknown>);
	} catch {
		// Codex can emit non-JSON diagnostics; the worker only trusts JSONL events.
	}
};

const linesFrom = (stream: Readable | null, onLine: (line: string) => void) => {
	if (!stream) return () => "";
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
		return buffer;
	};
};

const terminateChild = (child: CodexChild): void => {
	child.kill("SIGTERM");
	const escalation = setTimeout(() => child.kill("SIGKILL"), 1_000);
	escalation.unref();
};

async function runOnce(
	options: CodexImageRunOptions,
	dependencies: CodexRunnerDependencies,
): Promise<CodexImageRunResult> {
	if (options.signal?.aborted)
		throw new Error("Codex image generation was aborted");
	const cli = (dependencies.resolveCli ?? resolveCodexCli)();
	const spawn = dependencies.spawn ?? (spawnProcess as unknown as Spawn);
	const handoff =
		dependencies.handoffGeneratedImage ?? defaultHandoffGeneratedImage;
	const prompt = buildImageGenerationPrompt({
		prompt: options.prompt,
		aspectRatio: options.aspectRatio,
		generationMode: options.generationMode,
		panelCount: options.panelCount,
		panelRows: options.panelRows,
		panelColumns: options.panelColumns,
	});
	const child = spawn(
		cli.nodePath,
		[cli.scriptPath, ...buildCodexExecArgs({ cwd: options.cwd, prompt })],
		{
			cwd: options.cwd,
			env: codexWorkerEnvironment(),
			shell: false,
			windowsHide: true,
			stdio: ["ignore", "pipe", "pipe"],
		},
	);

	let threadId: string | undefined;
	let reportedPath: string | undefined;
	let stderrSeen = false;
	const finishStdout = linesFrom(child.stdout, (line) =>
		jsonLine(line, (event) => {
			if (
				event.type === "thread.started" &&
				typeof event.thread_id === "string"
			) {
				threadId = event.thread_id;
			}
			reportedPath ??= reportedPathIn(event);
		}),
	);
	if (child.stderr) {
		child.stderr.on("data", () => {
			stderrSeen = true;
		});
	}

	const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
	return new Promise<CodexImageRunResult>((resolve, reject) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			terminateChild(child);
			reject(
				new Error(`Codex image generation timed out after ${timeoutMs}ms`),
			);
		}, timeoutMs);
		const abort = () => {
			if (settled) return;
			settled = true;
			terminateChild(child);
			reject(new Error("Codex image generation was aborted"));
		};
		options.signal?.addEventListener("abort", abort, { once: true });
		const settle = (callback: () => void) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", abort);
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
				if (code !== 0) {
					reject(new Error("Codex CLI image generation failed"));
					return;
				}
				if (!threadId) {
					reject(new Error("Codex CLI did not report a thread id"));
					return;
				}
				void handoff({
					sourceRoot: options.sourceRoot,
					threadId,
					reportedPath,
					destination: options.destination,
				})
					.then((result) =>
						resolve({
							...result,
							threadId: threadId as string,
							executionId: threadId as string,
							warnings: stderrSeen ? ["Codex CLI emitted stderr"] : [],
						}),
					)
					.catch(reject);
			});
		});
	});
}

export function runCodexImageGeneration(
	options: CodexImageRunOptions,
	dependencies: CodexRunnerDependencies = {},
): Promise<CodexImageRunResult> {
	return runExclusiveHeavyJob(() => runOnce(options, dependencies));
}
