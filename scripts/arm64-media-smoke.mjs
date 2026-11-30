import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const execFile = promisify(execFileCallback);
const COMMAND_TIMEOUT_MS = 120_000;

export const parseFrameRate = (value) => {
	const [numerator, denominator] = String(value).split("/").map(Number);
	if (
		!Number.isFinite(numerator) ||
		!Number.isFinite(denominator) ||
		denominator === 0
	)
		return null;
	return numerator / denominator;
};

export const videoArgs = ({ color, output }) => [
	"-hide_banner",
	"-loglevel",
	"error",
	"-f",
	"lavfi",
	"-i",
	`color=c=${color}:s=320x180:r=24`,
	"-f",
	"lavfi",
	"-i",
	"anullsrc=channel_layout=stereo:sample_rate=48000",
	"-t",
	"1.5",
	"-c:v",
	"libx264",
	"-preset",
	"ultrafast",
	"-pix_fmt",
	"yuv420p",
	"-c:a",
	"aac",
	"-shortest",
	"-movflags",
	"+faststart",
	"-y",
	output,
];

export const imageVideoArgs = ({ input, output }) => [
	"-hide_banner",
	"-loglevel",
	"error",
	"-loop",
	"1",
	"-i",
	input,
	"-t",
	"1",
	"-vf",
	"scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
	"-r",
	"24",
	"-c:v",
	"libx264",
	"-preset",
	"ultrafast",
	"-an",
	"-movflags",
	"+faststart",
	"-y",
	output,
];

export function validateProbe(
	probe,
	{ width = 320, height = 180, audio = false } = {},
) {
	const streams = Array.isArray(probe?.streams) ? probe.streams : [];
	const video = streams.find((stream) => stream.codec_type === "video");
	const audioStream = streams.find((stream) => stream.codec_type === "audio");
	if (!video) throw new Error("Media probe did not find a video stream");
	if (video.codec_name !== "h264")
		throw new Error(`Expected H.264, got ${video.codec_name}`);
	if (video.width !== width || video.height !== height)
		throw new Error(
			`Expected ${width}x${height}, got ${video.width}x${video.height}`,
		);
	const fps = parseFrameRate(video.r_frame_rate);
	if (fps === null || Math.abs(fps - 24) > 0.01)
		throw new Error(`Expected 24 fps, got ${video.r_frame_rate}`);
	const duration = Number(probe?.format?.duration);
	if (!Number.isFinite(duration) || duration <= 0)
		throw new Error("Media probe did not report a positive duration");
	if (audio && (!audioStream || audioStream.codec_name !== "aac"))
		throw new Error("Expected an AAC audio stream");
	return { width, height, fps, duration, audio: Boolean(audioStream) };
}

const run = async (command, args, options = {}) => {
	const started = Date.now();
	const result = await execFile(command, args, {
		cwd: options.cwd,
		env: options.env,
		encoding: "utf8",
		maxBuffer: 4 * 1024 * 1024,
		timeout: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
		windowsHide: true,
	});
	return { ...result, durationMs: Date.now() - started };
};

const probe = async (ffprobe, file) => {
	const result = await run(ffprobe, [
		"-v",
		"error",
		"-print_format",
		"json",
		"-show_streams",
		"-show_format",
		file,
	]);
	return JSON.parse(result.stdout);
};

const sha256 = async (file) =>
	createHash("sha256")
		.update(await readFile(file))
		.digest("hex");

const fileBytes = async (file) => (await readFile(file)).byteLength;

const escapedConcatPath = (file) => file.replaceAll("'", "'\\''");

export async function runArm64MediaSmoke({
	ffmpeg = "ffmpeg",
	ffprobe = "ffprobe",
	root,
	removeRoot = true,
} = {}) {
	if (process.arch !== "arm64")
		throw new Error(`ARM64 media smoke requires arm64, got ${process.arch}`);
	const workRoot =
		root ?? (await mkdtemp(path.join(tmpdir(), "openslop-arm64-media-")));
	const started = Date.now();
	const cpuStart = process.cpuUsage();
	let peakRssBytes = process.memoryUsage().rss;
	const sample = setInterval(() => {
		peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
	}, 100);
	try {
		const ffmpegVersion = (await run(ffmpeg, ["-version"])).stdout.split(
			/\r?\n/,
		)[0];
		const ffprobeVersion = (await run(ffprobe, ["-version"])).stdout.split(
			/\r?\n/,
		)[0];
		const clipA = path.join(workRoot, "clip-a.mp4");
		const clipB = path.join(workRoot, "clip-b.mp4");
		const image = path.join(workRoot, "fixture.png");
		const imageVideo = path.join(workRoot, "image-video.mp4");
		const concatenated = path.join(workRoot, "concatenated.mp4");
		const concatList = path.join(workRoot, "concat.txt");
		await sharp({
			create: { width: 64, height: 64, channels: 3, background: "#2364aa" },
		})
			.png()
			.toFile(image);
		await run(ffmpeg, videoArgs({ color: "0x123456", output: clipA }));
		await run(ffmpeg, videoArgs({ color: "0xa65432", output: clipB }));
		await run(ffmpeg, imageVideoArgs({ input: image, output: imageVideo }));
		await writeFile(
			concatList,
			`file '${escapedConcatPath(clipA)}'\nfile '${escapedConcatPath(clipB)}'\n`,
		);
		await run(ffmpeg, [
			"-hide_banner",
			"-loglevel",
			"error",
			"-f",
			"concat",
			"-safe",
			"0",
			"-i",
			concatList,
			"-c",
			"copy",
			"-movflags",
			"+faststart",
			"-y",
			concatenated,
		]);
		const [clipProbe, imageProbe, concatenatedProbe] = await Promise.all([
			probe(ffprobe, clipA),
			probe(ffprobe, imageVideo),
			probe(ffprobe, concatenated),
		]);
		const clip = validateProbe(clipProbe, { audio: true });
		const imageResult = validateProbe(imageProbe);
		const concat = validateProbe(concatenatedProbe, { audio: true });
		const output = {
			architecture: process.arch,
			ffmpegVersion,
			ffprobeVersion,
			clip,
			imageToVideo: imageResult,
			concatenated: concat,
			outputBytes: await fileBytes(concatenated),
			outputSha256: await sha256(concatenated),
			durationMs: Date.now() - started,
			controllerPeakRssBytes: peakRssBytes,
			controllerCpuMicros: process.cpuUsage(cpuStart),
		};
		return output;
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
		const result = await runArm64MediaSmoke();
		console.log(`ARM64_MEDIA_SMOKE_RESULT=${JSON.stringify(result)}`);
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "ARM64 media smoke failed",
		);
		process.exitCode = 1;
	}
}
