import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	resolveVoiceClonePromptPath,
	voiceCloneProfileAvailable,
	voiceCloneRoot,
} from "../voice-clone-profile";

describe("voice clone profile storage", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("resolves a profile prompt below the configured local root", () => {
		vi.stubEnv(
			"OPENSLOP_OMNIVOICE_VOICE_CLONE_DIR",
			"C:/openslop-voice-clones",
		);

		expect(voiceCloneRoot()).toBe("C:/openslop-voice-clones");
		expect(resolveVoiceClonePromptPath("vietnamese-narrator-clone")).toBe(
			path.join(
				"C:/openslop-voice-clones",
				"vietnamese-narrator-clone",
				"voice_clone_prompt.pt",
			),
		);
	});

	it("rejects path traversal in profile IDs", () => {
		expect(() => resolveVoiceClonePromptPath("../outside")).toThrow();
	});

	it("reports whether the persisted prompt exists", () => {
		vi.stubEnv(
			"OPENSLOP_OMNIVOICE_VOICE_CLONE_DIR",
			"C:/path-that-does-not-exist-for-openslop-tests",
		);

		expect(voiceCloneProfileAvailable("vietnamese-narrator-clone")).toBe(false);
	});
});
