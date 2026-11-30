import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const execFile = promisify(execFileCallback);
const COMMAND_TIMEOUT_MS = 10 * 60 * 1000;

const run = async (command, args, options = {}) =>
	execFile(command, args, {
		cwd: options.cwd,
		env: options.env,
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
		timeout: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
		windowsHide: true,
	});

const sha256 = async (file) =>
	createHash("sha256")
		.update(await readFile(file))
		.digest("hex");

const browserCandidates = () =>
	[
		process.env.REMOTION_BROWSER_EXECUTABLE_PATH,
		"/usr/bin/chromium",
		"/usr/bin/chromium-browser",
		"/usr/bin/google-chrome",
		"/usr/bin/google-chrome-stable",
	].filter(Boolean);

const findBrowser = async () => {
	for (const candidate of browserCandidates()) {
		try {
			await access(candidate);
			return candidate;
		} catch {
			// Try the next supported system path.
		}
	}
	try {
		const result = await run("which", ["chromium"]);
		const candidate = result.stdout.trim().split(/\r?\n/)[0];
		if (candidate) return candidate;
	} catch {
		// The final error below is deliberately capability-only.
	}
	throw new Error("No supported ARM64 Chromium executable was found");
};

const props = {
	series: [],
	sequences: {},
	fps: 24,
	width: 1280,
	height: 720,
	totalDurationSec: 3,
	totalFrames: 72,
	transitionType: "none",
	transitionDurationSec: 0,
	captions: false,
	captionStyle: {
		font: "inter",
		fontSize: 40,
		casing: "none",
		alignX: "center",
		alignY: "bottom",
		lineMs: 1200,
		base: {
			fill: "#ffffff",
			bold: true,
			italic: false,
			underline: false,
			border: { width: 25, color: "#000000" },
			background: null,
		},
		activeWord: {
			fill: "#ffffff",
			bold: true,
			italic: false,
			underline: false,
			border: { width: 25, color: "#000000" },
			background: null,
		},
	},
	filmGrain: false,
	rgbSplit: false,
};

export function validateRemotionProbe(probe) {
	const video = probe?.streams?.find((stream) => stream.codec_type === "video");
	if (!video) throw new Error("Remotion output has no video stream");
	if (video.codec_name !== "h264")
		throw new Error("Remotion output is not H.264");
	if (video.width !== 1280 || video.height !== 720)
		throw new Error(
			`Remotion output is ${video.width}x${video.height}, expected 1280x720`,
		);
	const [numerator, denominator] = String(video.avg_frame_rate)
		.split("/")
		.map(Number);
	if (
		!Number.isFinite(numerator) ||
		!Number.isFinite(denominator) ||
		numerator / denominator !== 24
	)
		throw new Error(`Remotion output is not 24 fps: ${video.avg_frame_rate}`);
	const duration = Number(probe?.format?.duration);
	if (!Number.isFinite(duration) || duration < 2.9 || duration > 3.2)
		throw new Error(
			`Remotion output duration was ${duration}, expected about 3 seconds`,
		);
	return {
		width: video.width,
		height: video.height,
		fps: 24,
		duration,
		codec: video.codec_name,
	};
}

export async function runArm64RemotionSmoke({
	npx = "npx",
	ffprobe = "ffprobe",
	root,
	removeRoot = true,
} = {}) {
	if (process.arch !== "arm64")
		throw new Error(`ARM64 Remotion smoke requires arm64, got ${process.arch}`);
	const workRoot =
		root ?? (await mkdtemp(path.join(tmpdir(), "openslop-arm64-remotion-")));
	const started = Date.now();
	const cpuStart = process.cpuUsage();
	let peakRssBytes = process.memoryUsage().rss;
	const sample = setInterval(() => {
		peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
	}, 100);
	try {
		const browser = await findBrowser();
		const bundle = path.join(workRoot, "bundle");
		const propsFile = path.join(workRoot, "props.json");
		const output = path.join(workRoot, "render.mp4");
		await writeFile(propsFile, JSON.stringify(props));
		await run(npx, [
			"--no-install",
			"remotion",
			"bundle",
			"remotion/index.ts",
			`--out-dir=${bundle}`,
			"--log=error",
		]);
		const compositions = await run(npx, [
			"--no-install",
			"remotion",
			"compositions",
			bundle,
			`--browser-executable=${browser}`,
			"--log=info",
		]);
		if (
			!`${compositions.stdout}\n${compositions.stderr}`.includes(
				"VideoComposition",
			)
		)
			throw new Error(
				"Remotion composition discovery did not find VideoComposition",
			);
		await run(npx, [
			"--no-install",
			"remotion",
			"render",
			bundle,
			"VideoComposition",
			output,
			"--frames=0-71",
			"--codec=h264",
			`--browser-executable=${browser}`,
			"--concurrency=1",
			"--timeout=120000",
			`--props=${propsFile}`,
			"--log=error",
		]);
		const probeResult = await run(ffprobe, [
			"-v",
			"error",
			"-print_format",
			"json",
			"-show_streams",
			"-show_format",
			output,
		]);
		const metadata = validateRemotionProbe(JSON.parse(probeResult.stdout));
		return {
			architecture: process.arch,
			browser,
			composition: "VideoComposition",
			...metadata,
			bytes: (await readFile(output)).byteLength,
			sha256: await sha256(output),
			durationMs: Date.now() - started,
			controllerPeakRssBytes: peakRssBytes,
			controllerCpuMicros: process.cpuUsage(cpuStart),
		};
	} finally {
		clearInterval(sample);
		if (removeRoot) await rm(workRoot, { recursive: true, force: true });
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
	try {
		const result = await runArm64RemotionSmoke();
		console.log(`ARM64_REMOTION_SMOKE_RESULT=${JSON.stringify(result)}`);
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "ARM64 Remotion smoke failed",
		);
		process.exitCode = 1;
	}
}
