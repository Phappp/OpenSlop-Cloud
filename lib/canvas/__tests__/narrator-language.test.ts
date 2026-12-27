import { describe, expect, it } from "vitest";
import { narratorLanguageSync } from "../narrator-language";

describe("narratorLanguageSync", () => {
	it("never switches the managed English clone to an available Vietnamese voice", () => {
		expect(
			narratorLanguageSync("vi", {
				provider: "omnivoice",
				language: "en",
				pickedVoiceId: "foreign-narrator-clone",
			}),
		).toBeNull();
	});

	it("never switches a managed Vietnamese voice back to English", () => {
		expect(
			narratorLanguageSync("en", {
				provider: "omnivoice",
				language: "vi",
				pickedVoiceId: "vietnamese-narrator-clone",
			}),
		).toBeNull();
	});

	it("does not replace a custom voice", () => {
		expect(
			narratorLanguageSync("vi", {
				provider: "elevenlabs",
				language: "en",
				pickedVoiceId: "custom-voice",
			}),
		).toBeNull();
		expect(
			narratorLanguageSync("vi", {
				provider: "omnivoice",
				language: "vi",
				pickedVoiceId: "vietnamese-narrator-clone",
			}),
		).toBeNull();
	});

	it("does not change Auto or an already aligned clone", () => {
		expect(
			narratorLanguageSync("auto", {
				provider: "omnivoice",
				language: "en",
				pickedVoiceId: "foreign-narrator-clone",
			}),
		).toBeNull();
		expect(
			narratorLanguageSync("vi", {
				provider: "omnivoice",
				language: "vi",
				pickedVoiceId: "vietnamese-narrator-clone",
			}),
		).toBeNull();
	});
});
