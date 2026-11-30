import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const MOSS_MODEL_MARKER = ".openslop-moss-complete.json";
export const MOSS_SOURCE_MARKER = ".openslop-moss-source-complete.json";

export type MossStatus = {
	enabled: boolean;
	ready: boolean;
	modelDir?: string;
	sourceDir?: string;
	error?: string;
};

const requiredModelFiles = [
	"MOSS-TTS-Nano-100M-ONNX/moss_tts_prefill.onnx",
	"MOSS-TTS-Nano-100M-ONNX/moss_tts_decode_step.onnx",
	"MOSS-Audio-Tokenizer-Nano-ONNX/codec_browser_onnx_meta.json",
];

const completeMarker = (file: string): boolean => {
	try {
		const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
		return (
			!!parsed &&
			typeof parsed === "object" &&
			(parsed as { status?: unknown }).status === "complete"
		);
	} catch {
		return false;
	}
};

const configuredDirectory = (name: string): string | undefined => {
	const value = process.env[name];
	if (!value) return undefined;
	const resolved = path.resolve(value);
	return path.isAbsolute(value) ? resolved : undefined;
};

/** Readiness is an explicit local install contract; this function never downloads. */
export async function readMossStatus(): Promise<MossStatus> {
	if (process.env.OPENSLOP_MOSS_TTS_ENABLED !== "1") {
		return {
			enabled: false,
			ready: false,
			error: "MOSS TTS is disabled by default",
		};
	}

	const modelDir = configuredDirectory("OPENSLOP_MOSS_MODEL_DIR");
	const sourceDir = configuredDirectory("OPENSLOP_MOSS_SOURCE_DIR");
	if (!modelDir || !sourceDir) {
		return {
			enabled: true,
			ready: false,
			error:
				"MOSS TTS requires absolute OPENSLOP_MOSS_MODEL_DIR and OPENSLOP_MOSS_SOURCE_DIR",
		};
	}

	const modelMarker = path.join(modelDir, MOSS_MODEL_MARKER);
	const sourceMarker = path.join(sourceDir, MOSS_SOURCE_MARKER);
	const missing = [
		...(completeMarker(modelMarker) ? [] : [MOSS_MODEL_MARKER]),
		...(completeMarker(sourceMarker) ? [] : [MOSS_SOURCE_MARKER]),
		...requiredModelFiles
			.filter((relative) => !existsSync(path.join(modelDir, relative)))
			.map((relative) => path.join("model", relative)),
		...(["onnx_tts_runtime.py", "moss_arm64_audio.py"] as const)
			.filter((relative) => !existsSync(path.join(sourceDir, relative)))
			.map((relative) => path.join("source", relative)),
	];
	if (missing.length > 0) {
		return {
			enabled: true,
			ready: false,
			modelDir,
			sourceDir,
			error: `MOSS TTS install is incomplete: ${missing.join(", ")}`,
		};
	}

	return { enabled: true, ready: true, modelDir, sourceDir };
}
