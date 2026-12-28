import { describe, expect, it } from "vitest";
import { createCanvasElement } from "@/lib/canvas/create-canvas-element";
import { getElementBodyText } from "@/lib/canvas/osml-serializer";
import {
	speechSegments,
	omniVoiceEmotionInstruction,
	spokenText,
	voiceInput,
} from "@/lib/voice-cues";

describe("voice cues and OmniVoice emotion conditioning", () => {
	it("round trips distinct spans without speaking markup or isolating punctuation", () => {
		const text = "[tone=sad]Bạn[/tone] nghe [tone=excited]thấy gì[/tone]?";
		expect(getElementBodyText(createCanvasElement("speech", { text }))).toBe(
			text,
		);
		expect(spokenText(text)).toBe("Bạn nghe thấy gì?");
		expect(speechSegments(text)).toEqual([
			{ text: "Bạn", instruct: "low pitch" },
			{ text: "nghe" },
			{ text: "thấy gì?", instruct: "high pitch" },
		]);
	});
	it("keeps non-verbal cues inline and removes them from captions", () => {
		const line = "Bạn [sigh] nhìn ra ngoài, rồi [surprise-oh] đứng bật dậy.";
		expect(voiceInput(line)).toBe(line);
		expect(spokenText(line)).toBe("Bạn nhìn ra ngoài, rồi đứng bật dậy.");
	});

	it("maps a selected emotion to a whole-line supported style control", () => {
		expect(omniVoiceEmotionInstruction("excited")).toBe("high pitch");
		expect(omniVoiceEmotionInstruction("melancholic")).toBe("low pitch");
		expect(omniVoiceEmotionInstruction("calm")).toBe("moderate pitch");
	});

	it("leaves neutral and unknown labels unchanged", () => {
		expect(omniVoiceEmotionInstruction("neutral")).toBeUndefined();
		expect(omniVoiceEmotionInstruction("not-a-real-emotion")).toBeUndefined();
	});
});
