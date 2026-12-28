import {
	omniVoiceEmotionInstruction,
	speechSegments,
	spokenText,
	voiceInput,
} from "@/lib/voice-cues";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Caption } from "@remotion/captions";
import type { BundleFile } from "@/lib/api/asset-bundle";
import { toCaption } from "@/lib/captions/word-captions";
import type { VoiceInfo, VoiceSearchParams } from "@/lib/connectors/types";
import type { CodexJobScope } from "@/lib/workers/codex/worker";
import {
	readOmniVoiceStatus,
	type OmniVoiceStatus,
} from "@/lib/workers/omnivoice-tts/model";
import {
	runOmniVoiceTts,
	type OmniVoiceTtsRunOptions,
	type OmniVoiceTtsRunResult,
} from "@/lib/workers/omnivoice-tts/runner";
import { BaseProvider, type RawResult } from "../base";
import { timestampsFile } from "../timestamps-file";
import type { TTSProvider, TTSRequest } from "./base";
import {
	resolveVoiceClonePromptPath,
	voiceCloneProfileAvailable,
} from "@/lib/cinematic-v2/voice-clone-profile";

type OmniVoiceVoice = VoiceInfo & {
	languageCode?: string;
	instruct?: string;
	cloneProfileId?: string;
};

type RawOmniVoiceTts = {
	data: Buffer;
	textTimestamps: Caption[];
} & RawResult;

type OmniVoiceRunner = (
	options: OmniVoiceTtsRunOptions,
) => Promise<OmniVoiceTtsRunResult>;

// Generation handlers convert the catalog label to this vendor model id
// before invoking the provider.
const OMNIVOICE_MODEL = "omnivoice-pytorch";

const VOICES: readonly OmniVoiceVoice[] = [
	{
		id: "vietnamese-narrator-clone",
		name: "Vietnamese Narrator Clone",
		language: "vi",
		languageCode: "vi",
		gender: "masculine",
		description:
			"Authorized local OmniVoice clone profile for Vietnamese narration.",
		cloneProfileId: "vietnamese-narrator-clone",
	},
	{
		id: "foreign-narrator-clone",
		name: "Foreign Narrator Clone",
		language: "en",
		languageCode: "en",
		gender: "masculine",
		description:
			"Authorized local OmniVoice clone profile for foreign-market narration.",
		cloneProfileId: "foreign-narrator-clone",
	},
];

export const OMNIVOICE_BUILT_IN_VOICES: readonly VoiceInfo[] = VOICES.map(
	({
		languageCode: _languageCode,
		instruct: _instruct,
		cloneProfileId: _cloneProfileId,
		...voice
	}) => voice,
);

const voiceById = (voiceId: string) =>
	VOICES.find((voice) => voice.id === voiceId);

const assertJobScope = (scope: CodexJobScope): void => {
	for (const [name, value] of Object.entries(scope)) {
		if (!value || typeof value !== "string" || value.length > 256)
			throw new Error(`OmniVoice job scope is missing a valid ${name}`);
	}
};

const speedFor = (speed: TTSRequest["speed"]): number | undefined => {
	if (speed === "slow") return 0.85;
	if (speed === "fast") return 1.2;
	return speed === "medium" ? 1 : undefined;
};

/** OmniVoice returns audio but no word alignment. Keep captions usable until exact STT is requested. */
const approximateWordTimestamps = (
	text: string,
	durationSeconds: number,
): Caption[] => {
	const words = spokenText(text).trim().split(/\s+/).filter(Boolean);
	if (
		!words.length ||
		!Number.isFinite(durationSeconds) ||
		durationSeconds <= 0
	)
		return [];
	const totalWeight = words.reduce(
		(sum, word) =>
			sum + Math.max(1, word.replace(/[^\p{L}\p{N}]/gu, "").length),
		0,
	);
	let cursor = 0;
	return words.map((word, index) => {
		const end =
			index === words.length - 1
				? durationSeconds
				: cursor +
					durationSeconds *
						(Math.max(1, word.replace(/[^\p{L}\p{N}]/gu, "").length) /
							totalWeight);
		const caption = toCaption(word, cursor, Math.max(cursor, end));
		cursor = end;
		return caption;
	});
};

export class OmniVoiceTTS
	extends BaseProvider<TTSRequest, RawOmniVoiceTts>
	implements TTSProvider
{
	protected readonly blobConfig = { type: "tts", provider: "omnivoice" };

	constructor(
		private readonly getStatus: () => Promise<OmniVoiceStatus> = readOmniVoiceStatus,
		private readonly run: OmniVoiceRunner = runOmniVoiceTts,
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
					error: status.error ?? "OmniVoice is not ready",
				};
	}

	async getVoice(voiceId: string): Promise<VoiceInfo | null> {
		return voiceById(voiceId) ?? null;
	}

	async search(params: VoiceSearchParams): Promise<VoiceInfo[]> {
		const query = params.query?.toLowerCase();
		const found = OMNIVOICE_BUILT_IN_VOICES.filter(
			(voice) =>
				(!voice.id.endsWith("-clone") ||
					voiceCloneProfileAvailable(voice.id)) &&
				(!params.gender || voice.gender === params.gender) &&
				(!params.language || voice.language === params.language) &&
				(!query ||
					`${voice.name} ${voice.description}`.toLowerCase().includes(query)),
		);
		return params.limit ? found.slice(0, params.limit) : found;
	}

	async fetchVoicePreview(_url: string): Promise<Response> {
		throw new Error("OmniVoice local voices do not expose hosted previews");
	}

	protected toFiles(result: RawOmniVoiceTts): BundleFile[] {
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

	protected async _generate(params: TTSRequest): Promise<RawOmniVoiceTts> {
		if (params.model !== OMNIVOICE_MODEL)
			throw new Error(`OmniVoice has no TTS model "${params.model}"`);
		if (!this.workerScope)
			throw new Error("OmniVoice TTS requires a project-scoped job scope");
		assertJobScope(this.workerScope);
		const voice = voiceById(params.voiceId);
		if (!voice?.cloneProfileId)
			throw new Error(`Unknown OmniVoice voice "${params.voiceId}"`);
		const voiceClonePromptPath = voice.cloneProfileId
			? resolveVoiceClonePromptPath(voice.cloneProfileId)
			: undefined;
		if (
			voice.cloneProfileId &&
			!voiceCloneProfileAvailable(voice.cloneProfileId)
		)
			throw new Error(`OmniVoice clone profile is not available: ${voice.id}`);
		const status = await this.getStatus();
		if (!status.ready)
			throw new Error(status.error ?? "OmniVoice PyTorch is not ready");

		const temporaryDirectory = await mkdtemp(
			path.join(os.tmpdir(), "openslop-omnivoice-tts-"),
		);
		const destination = path.join(temporaryDirectory, "output.wav");
		try {
			const segments = speechSegments(params.prompt);
			const emotionInstruction = segments
				? undefined
				: omniVoiceEmotionInstruction(params.emotion);
			const result = await this.run({
				text: segments ? spokenText(params.prompt) : voiceInput(params.prompt),
				segments,
				language: voice.languageCode,
				// This is a whole-line style condition, distinct from inline
				// non-verbal tags such as [sigh] and [laughter].
				instruct: emotionInstruction,
				speed: speedFor(params.speed),
				model: status.model,
				device: status.device,
				dtype:
					process.env.OPENSLOP_OMNIVOICE_DTYPE ??
					(status.device.startsWith("cuda") ? "float16" : "float32"),
				numSteps: Number(process.env.OPENSLOP_OMNIVOICE_NUM_STEPS ?? "16"),
				voiceClonePromptPath,
				destination,
			});
			let offset = 0;
			const textTimestamps = segments
				? segments.flatMap((part, index) => {
						const duration = result.segmentSeconds?.[index];
						if (!duration || !Number.isFinite(duration) || duration < 0)
							throw new Error("Invalid speech segment duration");
						const start = offset;
						offset += duration * 1000;
						return approximateWordTimestamps(part.text, duration).map((c) => ({
							...c,
							startMs: c.startMs + start,
							endMs: c.endMs + start,
						}));
					})
				: approximateWordTimestamps(params.prompt, result.durationSeconds);
			if (
				segments &&
				(result.segmentSeconds?.length !== segments.length ||
					Math.abs(offset - result.durationSeconds * 1000) > 1)
			)
				throw new Error("Speech segment timing mismatch");
			return {
				data: result.data ?? (await readFile(destination)),
				textTimestamps,
				costUsd: 0,
				metadata: {
					provider: "omnivoice",
					model: params.model,
					voiceId: voice.id,
					cloneProfileId: voice.cloneProfileId,
					format: "wav",
					device: status.device,
					language: voice.languageCode,
					durationSec: result.durationSeconds,
					sampleRate: result.sampleRate,
					channels: result.channels,
					frameCount: result.frameCount,
					inferenceSeconds: result.inferenceSeconds,
					sha256: result.sha256,
					bytes: result.bytes,
					warnings: [
						...result.warnings,
						"Word timestamps are approximate until STT captions are regenerated.",
					],
				},
			};
		} finally {
			await rm(temporaryDirectory, { recursive: true, force: true });
		}
	}
}
