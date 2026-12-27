import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { QcCheckSchema, type QcCheck } from "./contracts";

const execFile = promisify(execFileCallback);

export type AudioMetrics = {
	durationSeconds: number;
	sampleRate: number;
	channels: number;
	integratedLufs: number;
	truePeakDbtp: number;
	loudnessRangeLu: number;
};

export type AudioQcOptions = {
	targetLufs?: number;
	lufsTolerance?: number;
	maxTruePeakDbtp?: number;
	lraLu?: readonly [number, number];
};

const numberAfter = (text: string, pattern: RegExp, name: string): number => {
	const match = text.match(pattern);
	const value = match ? Number(match[1]) : Number.NaN;
	if (!Number.isFinite(value))
		throw new Error(`FFmpeg audio QC did not report ${name}`);
	return value;
};

export function parseEbur128Output(
	output: string,
): Pick<AudioMetrics, "integratedLufs" | "truePeakDbtp" | "loudnessRangeLu"> {
	// Periodic meter lines contain running values too. Score the final summary.
	const summary = output.split("Summary:").at(-1) ?? output;
	return {
		integratedLufs: numberAfter(
			summary,
			/\bI:\s*(-?\d+(?:\.\d+)?)\s+LUFS/i,
			"integrated loudness",
		),
		loudnessRangeLu: numberAfter(
			summary,
			/\bLRA:\s*(-?\d+(?:\.\d+)?)\s+LU/i,
			"loudness range",
		),
		truePeakDbtp: numberAfter(
			summary,
			/\bPeak:\s*(-?\d+(?:\.\d+)?)\s+dB(?:FS|TP)/i,
			"true peak",
		),
	};
}

export function assessAudioMetrics(
	metrics: AudioMetrics,
	options: AudioQcOptions = {},
): QcCheck[] {
	const targetLufs = options.targetLufs ?? -14;
	const lufsTolerance = options.lufsTolerance ?? 1;
	const maxTruePeakDbtp = options.maxTruePeakDbtp ?? -1;
	const [minLra, maxLra] = options.lraLu ?? [5, 9];
	return [
		QcCheckSchema.parse({
			check_id: "audio-loudness",
			severity:
				Math.abs(metrics.integratedLufs - targetLufs) <= lufsTolerance
					? "INFO"
					: "WARN",
			status:
				Math.abs(metrics.integratedLufs - targetLufs) <= lufsTolerance
					? "PASS"
					: "WARN",
			measured: metrics.integratedLufs,
			limit: { targetLufs, tolerance: lufsTolerance },
			evidence: { ref: "ffmpeg:ebur128", confidence: 1 },
			suggested_fix:
				"Mix or loudnorm narration/music, then measure the encoded output again.",
		}),
		QcCheckSchema.parse({
			check_id: "audio-true-peak",
			severity: metrics.truePeakDbtp <= maxTruePeakDbtp ? "INFO" : "ERROR",
			status: metrics.truePeakDbtp <= maxTruePeakDbtp ? "PASS" : "FAIL",
			measured: metrics.truePeakDbtp,
			limit: { maxTruePeakDbtp },
			evidence: { ref: "ffmpeg:ebur128", confidence: 1 },
			suggested_fix:
				"Apply a bounded limiter before AAC encode and measure the final file.",
		}),
		QcCheckSchema.parse({
			check_id: "audio-lra",
			severity:
				metrics.loudnessRangeLu >= minLra && metrics.loudnessRangeLu <= maxLra
					? "INFO"
					: "WARN",
			status:
				metrics.loudnessRangeLu >= minLra && metrics.loudnessRangeLu <= maxLra
					? "PASS"
					: "WARN",
			measured: metrics.loudnessRangeLu,
			limit: { minLra, maxLra },
			evidence: { ref: "ffmpeg:ebur128", confidence: 1 },
		}),
	];
}

export async function probeAudioFile(
	filePath: string,
	options: AudioQcOptions & { ffmpegPath?: string; ffprobePath?: string } = {},
): Promise<{ metrics: AudioMetrics; checks: QcCheck[] }> {
	const ffprobe =
		options.ffprobePath ?? process.env.OPENSLOP_FFPROBE_PATH ?? "ffprobe";
	const ffmpeg =
		options.ffmpegPath ?? process.env.OPENSLOP_FFMPEG_PATH ?? "ffmpeg";
	const { stdout: probeStdout } = await execFile(
		ffprobe,
		[
			"-v",
			"error",
			"-print_format",
			"json",
			"-show_streams",
			"-show_format",
			filePath,
		],
		{ encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 },
	);
	const probe = JSON.parse(probeStdout) as {
		streams?: Array<{
			codec_type?: string;
			sample_rate?: string;
			channels?: number;
		}>;
		format?: { duration?: string };
	};
	const audio = probe.streams?.find((stream) => stream.codec_type === "audio");
	if (!audio) throw new Error("Audio QC requires an audio stream");
	const { stdout, stderr } = await execFile(
		ffmpeg,
		[
			"-hide_banner",
			"-nostats",
			"-i",
			filePath,
			"-vn",
			"-af",
			"ebur128=peak=true",
			"-f",
			"null",
			"-",
		],
		{ encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
	);
	const metrics: AudioMetrics = {
		...parseEbur128Output(`${stdout}\n${stderr}`),
		durationSeconds: Number(probe.format?.duration),
		sampleRate: Number(audio.sample_rate),
		channels: Number(audio.channels),
	};
	if (!Number.isFinite(metrics.durationSeconds) || metrics.durationSeconds <= 0)
		throw new Error("Audio QC could not determine duration");
	return { metrics, checks: assessAudioMetrics(metrics, options) };
}
