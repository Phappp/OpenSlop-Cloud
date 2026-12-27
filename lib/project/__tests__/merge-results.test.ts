import { it, expect } from "vitest";
import { mergeResults } from "../api";
import { EMPTY_SNAPSHOT } from "@/lib/generation/snapshots";
it("keeps background voice links during unrelated edits and applies intentional removal", () => {
	const voice = {
		...EMPTY_SNAPSHOT,
		result: { audioUrl: "local.wav", durationSec: 4 },
	};
	expect(
		mergeResults({ old: voice }, { edited: voice }, { old: voice, new: voice }),
	).toEqual({ edited: voice, new: voice });
	expect(
		mergeResults({ a: EMPTY_SNAPSHOT }, { a: EMPTY_SNAPSHOT }, { a: voice }),
	).toEqual({ a: voice });
});
