import { spawn as spawnProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { Readable, Writable } from "node:stream";
import path from "node:path";
import { runExclusiveHeavyJob } from "../resource-policy";

const MAX_TEXT_BYTES = 128 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;

export type MossTtsRunOptions = {
	text: string;
	voice: string;
	modelDir: string;
	sourceDir: string;
	destination: string;
	timeoutMs?: number;
	signal?: AbortSignal;
};

export type MossTtsRunResult = {
	data: Buffer;
	bytes: number;
	sha256: string;
	durationSeconds: number;
	sampleRate: number;
	channels: number;
	frameCount: number;
	generationHitFrameLimit: boolean;
	eosDetected: boolean;
	textChunks: string[];
	preparedTexts: string[];
	warnings: string[];
	inferenceSeconds?: number;
	realTimeFactor?: number;
	peakRssBytes?: number;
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

export type MossRunnerDependencies = {
	spawn?: Spawn;
	python?: string;
	worker?: string;
};

type WorkerResponse = {
	status?: unknown;
	destination?: unknown;
	bytes?: unknown;
	sha256?: unknown;
	durationSeconds?: unknown;
	sampleRate?: unknown;
	channels?: unknown;
	frameCount?: unknown;
	generationHitFrameLimit?: unknown;
	eosDetected?: unknown;
	textChunks?: unknown;
	preparedTexts?: unknown;
	warnings?: unknown;
	inferenceSeconds?: unknown;
	realTimeFactor?: unknown;
	peakRssBytes?: unknown;
	error?: unknown;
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

const stringArray = (value: unknown, label: string): string[] => {
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string"))
		throw new Error(`MOSS worker returned invalid ${label}`);
	return value;
};

async function runOnce(
	options: MossTtsRunOptions,
	dependencies: MossRunnerDependencies,
): Promise<MossTtsRunResult> {
	if (options.signal?.aborted) throw new Error("MOSS TTS worker was aborted");
	if (Buffer.byteLength(options.text, "utf8") > MAX_TEXT_BYTES)
		throw new Error("MOSS TTS text exceeded the size limit");
	if (!path.isAbsolute(options.destination))
		throw new Error("MOSS TTS destination must be absolute");
	if (!path.isAbsolute(options.modelDir) || !path.isAbsolute(options.sourceDir))
		throw new Error("MOSS TTS model and source directories must be absolute");

	const spawn = dependencies.spawn ?? (spawnProcess as unknown as Spawn);
	const python =
		dependencies.python ?? process.env.OPENSLOP_MOSS_PYTHON ?? "python3";
	const worker =
		dependencies.worker ??
		process.env.OPENSLOP_MOSS_WORKER ??
		path.join(process.cwd(), "scripts", "moss_tts_worker.py");
	const child = spawn(python, [worker, "--request-stdin"], {
		cwd: process.cwd(),
		env: {
			...process.env,
			PYTHONNOUSERSITE: "1",
			OMP_NUM_THREADS: "2",
			OPENBLAS_NUM_THREADS: "2",
			MKL_NUM_THREADS: "2",
			NUMEXPR_NUM_THREADS: "2",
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
			// Diagnostics are not the worker contract; only a JSON response is trusted.
		}
	});
	child.stderr?.setEncoding("utf8");
	child.stderr?.on("data", (chunk: string) => {
		stderr = `${stderr}${chunk}`.slice(-8_192);
	});
	child.stdin?.end(
		`${JSON.stringify({
			text: options.text,
			voice: options.voice,
			modelDir: options.modelDir,
			sourceDir: options.sourceDir,
			destination: options.destination,
			maxNewFrames: 375,
			voiceCloneMaxTextTokens: 75,
			doSample: true,
			sampleMode: "fixed",
			threadCount: 2,
		})}\n`,
	);

	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	return new Promise<MossTtsRunResult>((resolve, reject) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			terminateChild(child);
			reject(new Error(`MOSS TTS worker timed out after ${timeoutMs}ms`));
		}, timeoutMs);
		const abort = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", abort);
			terminateChild(child);
			reject(new Error("MOSS TTS worker was aborted"));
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
				reject(new Error("MOSS TTS process could not start", { cause: error })),
			),
		);
		child.on("close", (code) => {
			finishStdout();
			settle(() => {
				if (code !== 0)
					return reject(
						new Error(
							`MOSS TTS worker failed${stderr ? `: ${stderr.trim()}` : ""}`,
						),
					);
				if (!response || response.status !== "PASS")
					return reject(
						new Error(
							`MOSS TTS worker returned ${(response?.error as string | undefined) ?? "no result"}`,
						),
					);
				if (response.destination !== options.destination)
					return reject(new Error("MOSS TTS worker destination mismatch"));
				if (
					typeof response.bytes !== "number" ||
					response.bytes <= 0 ||
					response.bytes > MAX_AUDIO_BYTES ||
					typeof response.sha256 !== "string" ||
					!/^[a-f0-9]{64}$/i.test(response.sha256)
				)
					return reject(
						new Error("MOSS TTS worker returned invalid file metadata"),
					);
				void (async () => {
					const [file, details] = await Promise.all([
						readFile(options.destination),
						stat(options.destination),
					]);
					if (!details.isFile() || file.length !== response?.bytes)
						throw new Error("MOSS TTS output file size mismatch");
					if (
						file.subarray(0, 4).toString() !== "RIFF" ||
						file.subarray(8, 12).toString() !== "WAVE"
					)
						throw new Error("MOSS TTS output is not a RIFF/WAVE file");
					const digest = sha256(file);
					if (digest !== response?.sha256)
						throw new Error("MOSS TTS output SHA-256 mismatch");
					resolve({
						data: file,
						bytes: file.length,
						sha256: digest,
						durationSeconds: Number(response.durationSeconds),
						sampleRate: Number(response.sampleRate),
						channels: Number(response.channels),
						frameCount: Number(response.frameCount),
						generationHitFrameLimit: response.generationHitFrameLimit === true,
						eosDetected: response.eosDetected === true,
						textChunks: stringArray(response.textChunks, "textChunks"),
						preparedTexts: stringArray(response.preparedTexts, "preparedTexts"),
						warnings: stringArray(response.warnings ?? [], "warnings"),
						inferenceSeconds:
							typeof response.inferenceSeconds === "number"
								? response.inferenceSeconds
								: undefined,
						realTimeFactor:
							typeof response.realTimeFactor === "number"
								? response.realTimeFactor
								: undefined,
						peakRssBytes:
							typeof response.peakRssBytes === "number"
								? response.peakRssBytes
								: undefined,
					});
				})().catch(reject);
			});
		});
	});
}

export function runMossTts(
	options: MossTtsRunOptions,
	dependencies: MossRunnerDependencies = {},
): Promise<MossTtsRunResult> {
	return runExclusiveHeavyJob(() => runOnce(options, dependencies));
}
