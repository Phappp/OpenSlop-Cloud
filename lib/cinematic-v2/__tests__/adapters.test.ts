import { describe, expect, it } from "vitest";
import type { Caption } from "@remotion/captions";
import { adaptLegacyProjectToV2 } from "../project-adapter";
import { adaptTimestampedTtsToAlignment } from "../voice-adapter";
import { ProjectDataSchema } from "@/lib/project/store";

const caption = (text: string, startMs: number, endMs: number): Caption => ({
	text,
	startMs,
	endMs,
	timestampMs: startMs,
	confidence: 0.99,
});

describe("cinematic v2 legacy/provider adapters", () => {
	it("maps OSML scenes without mutating them and requires explicit asset rights", () => {
		const script =
			'<image id="img-1">A lighthouse in a storm.</image>\n<speech id="speech-1">The storm is closing in.</speech>\n--- Scene 2 ---\n<image id="img-2">A radio in darkness.</image>\n<speech id="speech-2">The radio goes silent.</speech>';
		const result = adaptLegacyProjectToV2({
			projectId: "project-1",
			revision: 1,
			locale: "en-US",
			script,
			store: ProjectDataSchema.parse({
				title: "Last Signal",
			}),
			generation: {},
		});
		expect(result.story.beats).toHaveLength(2);
		expect(result.story.beats[0].function).toBe("hook");
		expect(result.voice).toBeUndefined();
		expect(result.warnings).toContain(
			"No canonical V2 voice track was supplied; OmniVoice without timestamps is not converted to alignment",
		);
		expect(script).toContain("The radio goes silent");
	});

	it("converts real provider timestamps and refuses missing timestamps", () => {
		const aligned = adaptTimestampedTtsToAlignment({
			voiceAssetId: "voice-1",
			beatId: "beat-01",
			artifact: {
				durationSec: 2,
				sampleRate: 48_000,
				channels: 1,
				textTimestamps: [
					caption("Hello", 0, 500),
					caption("world", 500, 1_000),
				],
			},
		});
		expect(aligned.alignment?.duration_samples).toBe(96_000);
		expect(aligned.alignment?.segments[0].words[1].start_sample).toBe(24_000);
		expect(aligned.warnings).toEqual([]);

		const missing = adaptTimestampedTtsToAlignment({
			voiceAssetId: "voice-1",
			beatId: "beat-01",
			artifact: {
				durationSec: 2,
				sampleRate: 48_000,
				channels: 1,
			},
		});
		expect(missing.alignment).toBeUndefined();
		expect(missing.warnings[0]).toContain("no word timestamps");
	});
});
