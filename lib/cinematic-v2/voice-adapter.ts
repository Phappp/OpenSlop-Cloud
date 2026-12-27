import type { Caption } from "@remotion/captions";
import { AlignmentSchema, type Alignment } from "./contracts";

export type TimestampedTtsArtifact = {
	durationSec: number;
	sampleRate: number;
	channels: number;
	textTimestamps?: readonly Caption[];
};

export type VoiceAlignmentResult = {
	alignment?: Alignment;
	warnings: string[];
};

const sampleAtMs = (ms: number, sampleRate: number) =>
	Math.round((ms / 1000) * sampleRate);

/**
 * Converts provider timestamps only when the provider actually returned them.
 * Empty timestamps (the current OmniVoice adapter behavior) remain a review
 * condition; this function never spreads text evenly across the audio.
 */
export function adaptTimestampedTtsToAlignment(input: {
	voiceAssetId: string;
	beatId: string;
	segmentId?: string;
	artifact: TimestampedTtsArtifact;
}): VoiceAlignmentResult {
	const warnings: string[] = [];
	const { artifact } = input;
	if (!Number.isFinite(artifact.durationSec) || artifact.durationSec <= 0)
		throw new Error("TTS artifact duration must be positive");
	if (!Number.isInteger(artifact.sampleRate) || artifact.sampleRate <= 0)
		throw new Error("TTS artifact sample rate must be a positive integer");
	if (artifact.channels < 1)
		throw new Error("TTS artifact has no audio channels");
	if (artifact.sampleRate !== 48_000)
		warnings.push("Voice must be normalized to 48 kHz before final V2 render");

	const timestamps = artifact.textTimestamps ?? [];
	if (timestamps.length === 0) {
		warnings.push(
			"Provider returned no word timestamps; alignment is unavailable and requires ASR/forced alignment",
		);
		return { warnings };
	}
	const durationSamples = Math.round(
		artifact.durationSec * artifact.sampleRate,
	);
	const maxMs = artifact.durationSec * 1000 + 50;
	const words = timestamps.map((caption) => {
		if (
			caption.startMs < 0 ||
			caption.endMs <= caption.startMs ||
			caption.endMs > maxMs
		)
			throw new Error(`Invalid provider timestamp for word "${caption.text}"`);
		const startSample = sampleAtMs(caption.startMs, artifact.sampleRate);
		const endSample = sampleAtMs(caption.endMs, artifact.sampleRate);
		if (endSample <= startSample || endSample > durationSamples + 2)
			throw new Error(
				`Provider timestamp exceeds the TTS artifact for "${caption.text}"`,
			);
		return {
			text: caption.text,
			start_sample: startSample,
			end_sample: endSample,
			...(caption.confidence == null ? {} : { confidence: caption.confidence }),
		};
	});
	const alignment = AlignmentSchema.parse({
		schema_version: "alignment.v2",
		voice_asset_id: input.voiceAssetId,
		sample_rate: artifact.sampleRate,
		duration_samples: durationSamples,
		segments: [
			{
				segment_id: input.segmentId ?? `segment-${input.beatId}`,
				beat_id: input.beatId,
				text: words.map((word) => word.text).join(" "),
				start_sample: words[0].start_sample,
				end_sample: words.at(-1)?.end_sample ?? durationSamples,
				words,
			},
		],
	});
	return { alignment, warnings };
}
