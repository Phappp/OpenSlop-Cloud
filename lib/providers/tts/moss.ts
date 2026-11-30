import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BundleFile } from "@/lib/api/asset-bundle";
import type { VoiceInfo, VoiceSearchParams } from "@/lib/connectors/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";
import { readMossStatus, type MossStatus } from "@/lib/workers/moss-tts/model";
import {
	runMossTts,
	type MossTtsRunOptions,
	type MossTtsRunResult,
} from "@/lib/workers/moss-tts/runner";
import { BaseProvider, type RawResult } from "../base";
import { timestampsFile } from "../timestamps-file";
import type { TTSProvider, TTSRequest } from "./base";

type RawMossTts = {
	data: Buffer;
	textTimestamps: [];
} & RawResult;

type MossRunner = (options: MossTtsRunOptions) => Promise<MossTtsRunResult>;

const MOSS_MODEL = "moss-tts-nano";

/** Names published in the pinned model manifest; no reference-audio cloning is exposed. */
const VOICE_DEFINITIONS: readonly [string, string, "masculine" | "feminine"][] =
	[
		["Junhao", "zh", "masculine"],
		["Zhiming", "zh", "masculine"],
		["Weiguo", "zh", "masculine"],
		["Xiaoyu", "zh", "feminine"],
		["Yuewen", "zh", "feminine"],
		["Lingyu", "zh", "feminine"],
		["Trump", "en", "masculine"],
		["Ava", "en", "feminine"],
		["Bella", "en", "feminine"],
		["Adam", "en", "masculine"],
		["Nathan", "en", "masculine"],
		["Soyo", "ja", "feminine"],
		["Saki", "ja", "feminine"],
		["Mortis", "ja", "feminine"],
		["Umiri", "ja", "feminine"],
		["Mei", "ja", "feminine"],
		["Anon", "ja", "feminine"],
		["Arisa", "ja", "feminine"],
	];

export const MOSS_BUILT_IN_VOICES: readonly VoiceInfo[] = VOICE_DEFINITIONS.map(
	([name, language, gender]) => ({
		id: name,
		name,
		language,
		gender,
		description: `Pinned MOSS built-in ${language} voice (${gender}); no voice cloning`,
	}),
);

const voiceById = (voiceId: string) =>
	MOSS_BUILT_IN_VOICES.find((voice) => voice.id === voiceId);

const assertMossJobScope = (scope: CodexJobScope): void => {
	for (const [name, value] of Object.entries(scope)) {
		if (!value || typeof value !== "string" || value.length > 256)
			throw new Error(`MOSS job scope is missing a valid ${name}`);
	}
};

export class MossTTS
	extends BaseProvider<TTSRequest, RawMossTts>
	implements TTSProvider
{
	protected readonly blobConfig = { type: "tts", provider: "moss" };

	constructor(
		private readonly getStatus: () => Promise<MossStatus> = readMossStatus,
		private readonly run: MossRunner = runMossTts,
		private readonly workerScope?: CodexJobScope,
	) {
		super();
	}

	async validate() {
		const status = await this.getStatus();
		return status.ready
			? { ok: true as const }
			: {
					ok: false as const,
					error: status.error ?? "MOSS TTS is not ready",
				};
	}

	async getVoice(voiceId: string): Promise<VoiceInfo | null> {
		return voiceById(voiceId) ?? null;
	}

	async search(params: VoiceSearchParams): Promise<VoiceInfo[]> {
		const query = params.query?.toLowerCase();
		const found = MOSS_BUILT_IN_VOICES.filter(
			(voice) =>
				(!params.gender || voice.gender === params.gender) &&
				(!params.language || voice.language === params.language) &&
				(!query ||
					`${voice.name} ${voice.description}`.toLowerCase().includes(query)),
		);
		return params.limit ? found.slice(0, params.limit) : [...found];
	}

	async fetchVoicePreview(_url: string): Promise<Response> {
		throw new Error("MOSS built-in voices do not expose hosted previews");
	}

	protected toFiles(result: RawMossTts): BundleFile[] {
		return [
			{
				key: "audio",
				filename: "output.wav",
				data: result.data,
				contentType: "audio/wav",
			},
			timestampsFile(result.textTimestamps),
		];
	}

	protected async _generate(params: TTSRequest): Promise<RawMossTts> {
		if (params.model !== MOSS_MODEL)
			throw new Error(`MOSS has no TTS model "${params.model}"`);
		if (!this.workerScope)
			throw new Error("MOSS TTS requires a project-scoped job scope");
		assertMossJobScope(this.workerScope);
		const voice = voiceById(params.voiceId);
		if (!voice)
			throw new Error(`Unknown MOSS built-in voice "${params.voiceId}"`);
		const status = await this.getStatus();
		if (!status.ready || !status.modelDir || !status.sourceDir)
			throw new Error(status.error ?? "MOSS TTS is not ready");

		const temporaryDirectory = await mkdtemp(
			path.join(os.tmpdir(), "openslop-moss-tts-"),
		);
		const destination = path.join(temporaryDirectory, "output.wav");
		try {
			const result = await this.run({
				text: params.prompt,
				voice: voice.id,
				modelDir: status.modelDir,
				sourceDir: status.sourceDir,
				destination,
			});
			return {
				data: result.data ?? (await readFile(destination)),
				textTimestamps: [],
				costUsd: 0,
				metadata: {
					provider: "moss",
					model: params.model,
					voiceId: voice.id,
					durationSec: result.durationSeconds,
					sampleRate: result.sampleRate,
					channels: result.channels,
					frameCount: result.frameCount,
					generationHitFrameLimit: result.generationHitFrameLimit,
					eosDetected: result.eosDetected,
					textChunks: result.textChunks,
					preparedTexts: result.preparedTexts,
					sha256: result.sha256,
					bytes: result.bytes,
					inferenceSeconds: result.inferenceSeconds,
					realTimeFactor: result.realTimeFactor,
					peakRssBytes: result.peakRssBytes,
					warnings: result.warnings,
				},
			};
		} finally {
			await rm(temporaryDirectory, { recursive: true, force: true });
		}
	}
}
