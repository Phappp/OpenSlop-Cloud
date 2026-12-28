import { spawn as spawnProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { Readable, Writable } from "node:stream";
import path from "node:path";
import { runExclusiveHeavyJob } from "../resource-policy";

const MAX_TEXT_BYTES = 128 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

export type OmniVoiceTtsRunOptions = {
	segments?: { text: string; instruct?: string }[];
	text: string;
	language?: string;
	instruct?: string;
	speed?: number;
	model: string;
	device: string;
	dtype: string;
	numSteps: number;
	voiceClonePromptPath?: string;
	destination: string;
	timeoutMs?: number;
	signal?: AbortSignal;
};

export type OmniVoiceTtsRunResult = {
	segmentSeconds?: number[];
	data: Buffer;
	bytes: number;
	sha256: string;
	durationSeconds: number;
	sampleRate: number;
	channels: number;
	frameCount: number;
	inferenceSeconds?: number;
	warnings: string[];
};

type WorkerChild = {
	stdin: Writable | null;
	stdout: Readable | null;
	stderr: Readable | null;
	kill(signal?: NodeJS.Signals): boolean;
	on(event: "error", listener: (error: Error) => void): WorkerChild;
	on(event: "close", listener: (code: number | null) => void): WorkerChild;
};

type Spawn = (
	file: string,
	args: string[],
	options: {
		cwd: string;
		env: NodeJS.ProcessEnv;
		shell: false;
		windowsHide: boolean;
		stdio: ["pipe", "pipe", "pipe"];
	},
) => WorkerChild;

export type OmniVoiceRunnerDependencies = {
	spawn?: Spawn;
	python?: string;
	worker?: string;
};

type WorkerResponse = {
	segmentSeconds?: unknown;
	status?: unknown;
	destination?: unknown;
	bytes?: unknown;
	sha256?: unknown;
	durationSeconds?: unknown;
	sampleRate?: unknown;
	channels?: unknown;
	frameCount?: unknown;
	inferenceSeconds?: unknown;
	warnings?: unknown;
	error?: unknown;
};

const defaultPython = (): string => {
	if (process.env.OPENSLOP_OMNIVOICE_PYTHON?.trim())
		return process.env.OPENSLOP_OMNIVOICE_PYTHON;
	const local = path.join(
		process.cwd(),
		".venv-omnivoice",
		process.platform === "win32" ? "Scripts" : "bin",
		process.platform === "win32" ? "python.exe" : "python",
	);
	return existsSync(local) ? local : "python";
};

const terminateChild = (child: WorkerChild): void => {
	child.kill("SIGTERM");
	const escalation = setTimeout(() => child.kill("SIGKILL"), 1_000);
	escalation.unref();
};

const sha256 = (data: Buffer): string =>
	createHash("sha256").update(data).digest("hex");

const linesFrom = (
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

async function runOnce(
	options: OmniVoiceTtsRunOptions,
	dependencies: OmniVoiceRunnerDependencies,
): Promise<OmniVoiceTtsRunResult> {
	if (options.signal?.aborted) throw new Error("OmniVoice worker was aborted");
	if (Buffer.byteLength(options.text, "utf8") > MAX_TEXT_BYTES)
		throw new Error("OmniVoice text exceeded the size limit");
	if (!path.isAbsolute(options.destination))
		throw new Error("OmniVoice destination must be absolute");

	const spawn = dependencies.spawn ?? (spawnProcess as unknown as Spawn);
	const python = dependencies.python ?? defaultPython();
	const worker =
		dependencies.worker ??
		process.env.OPENSLOP_OMNIVOICE_WORKER ??
		path.join(process.cwd(), "scripts", "omnivoice_tts_worker.py");
	const child = spawn(python, [worker, "--request-stdin"], {
		cwd: process.cwd(),
		env: {
			...process.env,
			PYTHONNOUSERSITE: "1",
			PYTHONIOENCODING: "utf-8",
			OMP_NUM_THREADS: process.env.OPENSLOP_OMNIVOICE_THREADS ?? "2",
			TOKENIZERS_PARALLELISM: "false",
		},
		shell: false,
		windowsHide: true,
		stdio: ["pipe", "pipe", "pipe"],
	});

	let response: WorkerResponse | undefined;
	let stderr = "";
	const finishStdout = linesFrom(child.stdout, (line) => {
		try {
			const parsed: unknown = JSON.parse(line);
			if (parsed && typeof parsed === "object")
				response = parsed as WorkerResponse;
		} catch {
			// Only the JSON response line is part of the worker contract.
		}
	});
	child.stderr?.setEncoding("utf8");
	child.stderr?.on("data", (chunk: string) => {
		stderr = `${stderr}${chunk}`.slice(-8_192);
	});
	child.stdin?.end(
		`${JSON.stringify({
			text: options.text,
			segments: options.segments,
			language: options.language,
			instruct: options.instruct,
			speed: options.speed,
			model: options.model,
			device: options.device,
			dtype: options.dtype,
			numSteps: options.numSteps,
			voiceClonePromptPath: options.voiceClonePromptPath,
			destination: options.destination,
		})}\n`,
	);

	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	return new Promise<OmniVoiceTtsRunResult>((resolve, reject) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			terminateChild(child);
			reject(new Error(`OmniVoice worker timed out after ${timeoutMs}ms`));
		}, timeoutMs);
		const abort = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", abort);
			terminateChild(child);
			reject(new Error("OmniVoice worker was aborted"));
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
					new Error("OmniVoice process could not start", { cause: error }),
				),
			),
		);
		child.on("close", (code) => {
			finishStdout();
			settle(() => {
				if (code !== 0)
					return reject(
						new Error(
							`OmniVoice worker failed${response?.error ? `: ${String(response.error)}` : stderr ? `: ${stderr.trim()}` : ""}`,
						),
					);
				if (!response || response.status !== "PASS")
					return reject(
						new Error(
							`OmniVoice worker returned ${(response?.error as string | undefined) ?? "no result"}`,
						),
					);
				if (response.destination !== options.destination)
					return reject(new Error("OmniVoice worker destination mismatch"));
				if (
					typeof response.bytes !== "number" ||
					response.bytes <= 0 ||
					response.bytes > MAX_AUDIO_BYTES ||
					typeof response.sha256 !== "string" ||
					!/^[a-f0-9]{64}$/i.test(response.sha256)
				)
					return reject(
						new Error("OmniVoice worker returned invalid file metadata"),
					);
				void (async () => {
					const [file, details] = await Promise.all([
						readFile(options.destination),
						stat(options.destination),
					]);
					if (!details.isFile() || file.length !== response?.bytes)
						throw new Error("OmniVoice output file size mismatch");
					if (
						file.subarray(0, 4).toString() !== "RIFF" ||
						file.subarray(8, 12).toString() !== "WAVE"
					)
						throw new Error("OmniVoice output is not a RIFF/WAVE file");
					const digest = sha256(file);
					if (digest !== response?.sha256)
						throw new Error("OmniVoice output SHA-256 mismatch");
					resolve({
						data: file,
						bytes: file.length,
						sha256: digest,
						durationSeconds: Number(response.durationSeconds),
						sampleRate: Number(response.sampleRate),
						channels: Number(response.channels),
						frameCount: Number(response.frameCount),
						segmentSeconds: Array.isArray(response.segmentSeconds)
							? response.segmentSeconds.map(Number)
							: undefined,
						inferenceSeconds:
							typeof response.inferenceSeconds === "number"
								? response.inferenceSeconds
								: undefined,
						warnings: Array.isArray(response.warnings)
							? response.warnings.filter(
									(item): item is string => typeof item === "string",
								)
							: [],
					});
				})().catch(reject);
			});
		});
	});
}

export function runOmniVoiceTts(
	options: OmniVoiceTtsRunOptions,
	dependencies: OmniVoiceRunnerDependencies = {},
): Promise<OmniVoiceTtsRunResult> {
	return runExclusiveHeavyJob(() => runOnce(options, dependencies));
}
