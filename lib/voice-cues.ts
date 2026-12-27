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
// Adjacent brackets delimit editor scope. OmniVoice only accepts the leading cue.
export function voiceInput(text: string) {
	return text.replace(
		new RegExp(cuePattern().source + "\\[([^\\[\\]\\n]+)\\]", "g"),
		(all, tag, phrase) =>
			Object.hasOwn(cues, phrase) ? all : "[" + tag + "] " + phrase,
	);
}
export function spokenText(text: string) {
	const clean = voiceInput(text).replace(cuePattern(), "");
	return clean === text
		? text
		: clean
				.replace(/[ \t]+/g, " ")
				.replace(/ +([,.!?])/g, "$1")
				.trim();
}
export const cueInstruction =
	"For OmniVoice PyTorch only, automatically assess each newly written speech line in context. Insert a single inline sound immediately before the reaction when natural. Use sigh for exhaustion or relief, laughter for genuine amusement, question for doubt, surprise for a revelation. Leave neutral narration untagged. Avoid repeated cues, never split words or change the cloned speaker. Preserve supplied verbatim scripts. Allowed tags: " +
	Object.keys(cues)
		.map((k) => "[" + k + "]")
		.join(", ");
