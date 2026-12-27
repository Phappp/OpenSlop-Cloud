import { randomUUID } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { openAsBlob } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
	makeCancelSignal,
	openBrowser,
	renderMedia,
	selectComposition,
	type CancelSignal,
} from "@remotion/renderer";
import { putLocalObject } from "@/lib/api/local-storage";
import { requiredEnv } from "@/lib/env";
import { errorMessage } from "@/lib/errors";
import {
	LOCAL_RENDER_BUCKET,
	type RenderInputRequest,
	type RenderBackend,
	type RenderProgress,
} from "./render-api";
import { renderScale } from "./resolutions";
import { COMPOSITION_ID } from "./types";
import { runExclusiveHeavyJob } from "@/lib/workers/resource-policy";

// next dev loads each route's modules separately, so both render routes share this through globalThis
const renders = ((
	globalThis as { openslopRenders?: Map<string, RenderProgress> }
).openslopRenders ??= new Map());

const MAX_LOCAL_RENDER_BYTES = 400 * 1024 * 1024;
const DEFAULT_RENDER_TIMEOUT_MS = 15 * 60 * 1000;
const execFile = promisify(execFileCallback);

const renderCancels = ((
	globalThis as { openslopRenderCancels?: Map<string, () => void> }
).openslopRenderCancels ??= new Map());

const renderTimeoutMs = (): number => {
	const configured = Number(process.env.OPENSLOP_RENDER_TIMEOUT_MS);
	return Number.isFinite(configured) && configured >= 60_000
		? Math.min(configured, 30 * 60 * 1000)
		: DEFAULT_RENDER_TIMEOUT_MS;
};

export const localRender: RenderBackend = {
	// Returns at once; the render runs on and reports through `progress`
	start: async (request) => {
		const renderId = randomUUID();
		const { cancelSignal, cancel: signalCancel } = makeCancelSignal();
		let cancelRequested = false;
		let timedOut = false;
		const requestCancel = () => {
			cancelRequested = true;
			signalCancel();
		};
		renderCancels.set(renderId, requestCancel);
		renders.set(renderId, { type: "progress", progress: 0 });
		runExclusiveHeavyJob(() =>
			render(renderId, request, cancelSignal, () => {
				timedOut = true;
				requestCancel();
			}),
		)
			.catch((error) =>
				renders.set(renderId, {
					type: "error",
					message: timedOut
						? "Local render timed out"
						: cancelRequested
							? "Render cancelled"
							: errorMessage(error),
				}),
			)
			.finally(() => renderCancels.delete(renderId));
		return { renderId, bucketName: LOCAL_RENDER_BUCKET };
	},

	progress: async ({ renderId }) =>
		renders.get(renderId) ?? { type: "error", message: "Unknown render" },

	cancel: async ({ renderId }) => {
		renderCancels.get(renderId)?.();
		renders.set(renderId, { type: "error", message: "Render cancelled" });
	},
};

async function render(
	renderId: string,
	{ inputProps, resolution }: RenderInputRequest,
	cancelSignal: CancelSignal,
	cancel: () => void,
): Promise<void> {
	const serveUrl = requiredEnv(
		"REMOTION_SERVE_URL",
		process.env.REMOTION_SERVE_URL,
	);
	const browser = await openBrowser("chrome", {
		browserExecutable: process.env.REMOTION_BROWSER_EXECUTABLE_PATH ?? null,
	});
	const outputLocation = path.join(tmpdir(), `openslop-${renderId}.mp4`);
	try {
		const composition = await selectComposition({
			serveUrl,
			id: COMPOSITION_ID,
			inputProps,
			puppeteerInstance: browser,
		});
		let timeout: NodeJS.Timeout | undefined;
		try {
			await Promise.race([
				renderMedia({
					composition,
					serveUrl,
					codec: "h264",
					inputProps,
					scale: renderScale(resolution),
					outputLocation,
					puppeteerInstance: browser,
					cancelSignal,
					onProgress: ({ progress }) =>
						renders.set(renderId, { type: "progress", progress }),
				}),
				new Promise<never>((_, reject) => {
					timeout = setTimeout(() => {
						cancel();
						reject(new Error("Local render timed out"));
					}, renderTimeoutMs());
				}),
			]);
		} finally {
			if (timeout) clearTimeout(timeout);
		}
		const information = await stat(outputLocation);
		if (information.size > MAX_LOCAL_RENDER_BYTES)
			throw new Error("Local render exceeded the 400 MiB output limit");
		const durationSec = await validateRenderedVideo(outputLocation, {
			width: Math.round(inputProps.width * renderScale(resolution)),
			height: Math.round(inputProps.height * renderScale(resolution)),
			fps: inputProps.fps,
			frames: composition.durationInFrames,
			narrated: Boolean(
				(inputProps.sequences as { speech?: unknown[] } | undefined)?.speech
					?.length,
			),
		});
		const video = await openAsBlob(outputLocation);
		const url = await putLocalObject(`renders/${renderId}/video.mp4`, video, {
			contentType: "video/mp4",
			overwrite: false,
		});
		renders.set(renderId, {
			type: "done",
			url: `${url}?download=video.mp4`,
			size: video.size,
			durationSec,
		});
	} finally {
		await Promise.all([
			browser.close({ silent: true }),
			rm(outputLocation, { force: true }),
		]);
	}
}

async function validateRenderedVideo(
	outputLocation: string,
	expected: {
		width: number;
		height: number;
		fps: number;
		frames: number;
		narrated: boolean;
	},
): Promise<number> {
	const ffprobe = process.env.OPENSLOP_FFPROBE_PATH ?? "ffprobe";
	const { stdout } = await execFile(
		ffprobe,
		[
			"-v",
			"error",
			"-print_format",
			"json",
			"-show_streams",
			"-show_format",
			outputLocation,
		],
		{ encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 },
	);
	const probe = JSON.parse(stdout) as {
		streams?: Array<{
			codec_type?: string;
			codec_name?: string;
			width?: number;
			height?: number;
			avg_frame_rate?: string;
			duration?: string;
			nb_frames?: string;
		}>;
		format?: { duration?: string };
	};
	const video = probe.streams?.find((stream) => stream.codec_type === "video");
	if (!video) throw new Error("Rendered MP4 has no video stream");
	if (video.codec_name !== "h264")
		throw new Error(`Rendered MP4 is not H.264: ${video.codec_name}`);
	if (video.width !== expected.width || video.height !== expected.height)
		throw new Error(
			`Rendered MP4 dimensions ${video.width}x${video.height} do not match ${expected.width}x${expected.height}`,
		);
	const [numerator, denominator] = String(video.avg_frame_rate)
		.split("/")
		.map(Number);
	if (
		!Number.isFinite(numerator) ||
		!Number.isFinite(denominator) ||
		denominator === 0 ||
		Math.abs(numerator / denominator - expected.fps) > 0.01
	)
		throw new Error(
			`Rendered MP4 frame rate is invalid: ${video.avg_frame_rate}`,
		);
	const durationSec = Number(probe.format?.duration);
	if (!Number.isFinite(durationSec) || durationSec <= 0)
		throw new Error("Rendered MP4 has no positive duration");
	const actualFrames = Number(video.nb_frames);
	if (Number.isFinite(actualFrames) && actualFrames !== expected.frames)
		throw new Error("Rendered MP4 frame count does not match the timeline");
	if (
		Math.abs(
			Number(video.duration ?? durationSec) * expected.fps - expected.frames,
		) > 2
	)
		throw new Error("Rendered MP4 duration does not match the timeline");
	if (
		expected.narrated &&
		!probe.streams?.some(
			(s) => s.codec_type === "audio" && Number(s.duration ?? durationSec) > 0,
		)
	)
		throw new Error("Rendered narration is missing its audio stream");
	return durationSec;
}
