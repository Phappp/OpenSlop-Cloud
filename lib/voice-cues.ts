export const cues = {
	laughter: "😄 Cười",
	sigh: "😮‍💨 Thở dài",
	"confirmation-en": "👍 Xác nhận",
	"question-en": "🤔 Thắc mắc",
	"question-ah": "😯 Hỏi lại",
	"question-oh": "🧐 Nghi vấn",
	"question-ei": "😲 Bất ngờ",
	"question-yi": "🤨 Hoài nghi",
	"surprise-ah": "😮 Ngạc nhiên",
	"surprise-oh": "😳 Sửng sốt",
	"surprise-wa": "😲 Kinh ngạc",
	"surprise-yo": "😯 Bất ngờ",
	"dissatisfaction-hnn": "😒 Bất mãn",
} as const;
export const cuePattern = () =>
	new RegExp("\\[(" + Object.keys(cues).join("|") + ")\\]", "g");
// Adjacent brackets delimit editor scope. These are non-verbal events, not a
// sentence-wide emotion control; they stay inline at the point where the
// event should be heard.
export function voiceInput(text: string) {
	return text.replace(
		new RegExp(cuePattern().source + "\\[([^\\[\\]\\n]+)\\]", "g"),
		(all, tag, phrase) =>
			Object.hasOwn(cues, phrase) ? all : "[" + tag + "] " + phrase,
	);
}

/**
 * OmniVoice's clone path does not accept arbitrary emotion labels. It does
 * accept a small set of style controls in its conditioning string, so map the
 * editor's richer emotion vocabulary to the closest supported whole-line
 * control. Unknown labels deliberately stay unset (fail closed).
 */
const OMNIVOICE_EMOTION_INSTRUCTIONS: Readonly<Record<string, string>> = {
	// Higher energy / brighter delivery.
	happy: "high pitch",
	excited: "high pitch",
	enthusiastic: "high pitch",
	elated: "high pitch",
	euphoric: "high pitch",
	triumphant: "high pitch",
	amazed: "high pitch",
	surprised: "high pitch",
	curious: "high pitch",
	anticipation: "high pitch",
	alarmed: "high pitch",
	panicked: "high pitch",
	agitated: "high pitch",
	angry: "high pitch",
	mad: "high pitch",
	outraged: "high pitch",
	threatened: "high pitch",
	proud: "high pitch",
	confident: "high pitch",

	// Lower, heavier, or restrained delivery.
	sad: "low pitch",
	dejected: "low pitch",
	melancholic: "low pitch",
	disappointed: "low pitch",
	hurt: "low pitch",
	guilty: "low pitch",
	bored: "low pitch",
	tired: "low pitch",
	rejected: "low pitch",
	wistful: "low pitch",
	apologetic: "low pitch",
	hesitant: "low pitch",
	insecure: "low pitch",
	confused: "low pitch",
	resigned: "low pitch",
	skeptical: "low pitch",
	contemplative: "low pitch",
	mysterious: "low pitch",
	frustrated: "low pitch",
	disgusted: "low pitch",
	contempt: "low pitch",
	envious: "low pitch",
	sarcastic: "low pitch",
	ironic: "low pitch",

	// Stable narration. We leave neutral unset so the cloned voice remains
	// unchanged when no emotion was selected.
	content: "moderate pitch",
	peaceful: "moderate pitch",
	serene: "moderate pitch",
	calm: "moderate pitch",
	grateful: "moderate pitch",
	affectionate: "moderate pitch",
	trust: "moderate pitch",
	sympathetic: "moderate pitch",
	distant: "moderate pitch",
};

export function omniVoiceEmotionInstruction(
	emotion: string | undefined,
): string | undefined {
	const normalized = emotion?.trim().toLowerCase();
	return normalized && Object.hasOwn(OMNIVOICE_EMOTION_INSTRUCTIONS, normalized)
		? OMNIVOICE_EMOTION_INSTRUCTIONS[normalized]
		: undefined;
}
export type VoicePart = { text: string; tone?: string };
export function voiceParts(text: string): VoicePart[] {
	const parts: VoicePart[] = [];
	let cursor = 0;
	for (const m of text.matchAll(/\[tone=([a-z-]+)\]([\s\S]+?)\[\/tone\]/gu)) {
		if (!omniVoiceEmotionInstruction(m[1])) continue;
		if (m.index > cursor) parts.push({ text: text.slice(cursor, m.index) });
		parts.push({ text: m[2], tone: m[1] });
		cursor = m.index + m[0].length;
	}
	if (cursor < text.length || !parts.length)
		parts.push({ text: text.slice(cursor) });
	return parts;
}
export function speechSegments(text: string) {
	const parts = voiceParts(text);
	if (!parts.some((p) => p.tone)) return;
	const segments: { text: string; instruct?: string }[] = [];
	let prefix = "";
	for (const part of parts) {
		const value = spokenText(part.text).trim();
		const last = segments.at(-1);
		if (!/[\p{L}\p{N}]/u.test(value)) {
			if (last) last.text += value;
			else prefix += value;
			continue;
		}
		segments.push({
			text: prefix + value,
			instruct: omniVoiceEmotionInstruction(part.tone),
		});
		prefix = "";
	}
	if (!segments.length || segments.length > 64)
		throw new Error("Expected 1–64 spoken phrases");
	return segments;
}
export function spokenText(text: string) {
	const clean = voiceInput(
		voiceParts(text)
			.map((p) => p.text)
			.join(""),
	).replace(cuePattern(), "");
	return clean === text
		? text
		: clean
				.replace(/[ \t]+/g, " ")
				.replace(/ +([,.!?])/g, "$1")
				.trim();
}
export const cueInstruction =
	"For OmniVoice PyTorch only, set the speech emotion attribute when the delivery of the whole line should be emotional; do not use a non-verbal cue to encode a whole-line emotion. Use inline cues only for an actual short event at that exact point in the line: [sigh] for a sigh, [laughter] for laughter, and question/surprise cues only when that vocal event is genuinely heard. Leave neutral narration untagged. Avoid repeated cues, never split words or change the cloned speaker. Preserve supplied verbatim scripts. Allowed tags: " +
	Object.keys(cues)
		.map((k) => "[" + k + "]")
		.join(", ");
