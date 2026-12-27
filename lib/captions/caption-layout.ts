import {
	createTikTokStyleCaptions,
	type Caption,
	type TikTokToken,
} from "@remotion/captions";
import { closesWordBefore, joinWords } from "./word-spacing";

export type CaptionWord = {
	text: string;
	active: boolean;
};

/** A page of captions shown together. */
export type CaptionLine = {
	/** Where the line's first token sits in the element's captions; tokens map to captions one to one. */
	firstWordIndex: number;
	/** Remotion holds a line until the next one starts; the last line ends with its last word. */
	startMs: number;
	durationMs: number;
	tokens: TikTokToken[];
};

export const lineText = ({ tokens }: CaptionLine): string =>
	joinWords(tokens.map(({ text }) => text));

/** The line's words, the one being spoken at `seconds` marked active. */
export function wordsAt(
	tokens: readonly TikTokToken[],
	seconds: number,
): CaptionWord[] {
	const active = tokens.findLastIndex(({ fromMs }) => fromMs <= seconds * 1000);
	return tokens.map(({ text }, index) => ({ text, active: index === active }));
}

const vietnamese =
	/[ăđơưạ-ỹ]|(?:^|\s)(?:tôi|không|trong|và|khi|trên|ông|thì|nhìn|chưa|còn|này|vào)(?=\s|[.,!?]|$)/iu;
const weakEnd =
	/^(và|hoặc|nhưng|vì|để|mà|với|của|từ|đến|trên|dưới|trong|ngoài|tại|bằng|vào|một|những|các|chiếc|cái|ngọn|đã|sẽ|đang|chưa|không|rất|vẫn|bị|phải|vừa|khi|nếu|thì|còn|bỗng)$/u;
const phrase =
	/^(bắt đầu|rung chuyển|bên dưới|bên trên|bên kia|điện thoại|liên lạc|tín hiệu|ánh sáng|tháp canh|căn phòng|cửa sổ|cầu gãy|thức ăn|đội trưởng|ông lâm|có thể|bây giờ|lúc này|đầu tiên|cuối cùng|đúng lúc|bao giờ|nhận ra|quay lại|trở thành|thung lũng|an toàn|dự phòng|giữ ấm|thứ \d+)$/u;

/** Choose all boundaries together so a good early cut doesn't strand the last word. */
function vietnameseLines(
	words: Caption[],
	target: number,
	offset: number,
): CaptionLine[] {
	const n = words.length;
	const scores = Array<number>(n + 1).fill(Infinity);
	const ends = Array<number>(n);
	scores[n] = 0;
	const clean = words.map((w) =>
		w.text
			.trim()
			.toLowerCase()
			.replace(/[.,!?;:…]+$/u, ""),
	);
	for (let i = n - 1; i >= 0; i--) {
		let length = 0;
		for (let j = i + 1; j <= n; j++) {
			const last = words[j - 1];
			const next = words[j];
			length += last.text.trim().length + Number(j > i);
			if (next && closesWordBefore(next.text)) continue;
			const gap = next ? next.startMs - last.endMs : 0;
			const ms = (next?.startMs ?? last.endMs) - words[i].startMs;
			const end = /[.!?…][”"']?$/u.test(last.text.trim());
			const comma = /[,;:]$/u.test(last.text.trim());
			const pair = clean[j - 1] + " " + clean[j];
			let cost =
				2 +
				((ms - target) / 650) ** 2 +
				Math.max(0, length - 38) ** 2 / 10 +
				Math.max(0, 3 - (j - i)) * 3 +
				Math.max(0, 800 - ms) / 120;
			if (next) {
				if (end || gap >= 450) cost -= 6;
				else if (comma || gap >= 220) cost -= 3;
				else if (
					phrase.test(pair) ||
					weakEnd.test(clean[j - 1]) ||
					/^(con đường|người đón|ngày thứ|ba lô|sơ cứu|đi thẳng|(?:chân|tay|mắt|tìm|gọi|giúp|cứu|đón|cạnh|sau) bạn)$/u.test(
						pair,
					)
				)
					cost += 10;
				else if (/^(nhưng|rồi|khi|và|nếu|bắt|vì|bạn)$/u.test(clean[j]))
					cost -= 1;
			}
			if (cost + scores[j] < scores[i]) {
				scores[i] = cost + scores[j];
				ends[i] = j;
			}
			if (end || gap >= 450 || j - i >= 9 || length >= 46) break;
		}
	}
	const lines: CaptionLine[] = [];
	for (let i = 0; i < n; i = ends[i]) {
		const j = ends[i];
		const startMs = words[i].startMs;
		lines.push({
			firstWordIndex: offset + i,
			startMs,
			durationMs: (words[j]?.startMs ?? words[j - 1].endMs) - startMs,
			tokens: words.slice(i, j).map((w) => ({
				text: w.text.trimStart(),
				fromMs: w.startMs,
				toMs: w.endMs,
			})),
		});
	}
	return lines;
}

export function groupIntoLines(
	captions: Caption[],
	lineMs: number,
	indexOffset = 0,
): CaptionLine[] {
	if (
		lineMs >= 800 &&
		Number.isFinite(lineMs) &&
		vietnamese.test(
			captions
				.map((c) => c.text)
				.join(" ")
				.normalize("NFC"),
		)
	) {
		return vietnameseLines(captions, lineMs, indexOffset);
	}
	const { pages } = createTikTokStyleCaptions({
		// Remotion starts a line only at a word with a leading space, regardless of language
		captions: captions.map((caption) => ({
			...caption,
			text: closesWordBefore(caption.text) ? caption.text : ` ${caption.text}`,
		})),
		combineTokensWithinMilliseconds: lineMs,
	});
	const lines: CaptionLine[] = [];
	let nextWordIndex = indexOffset;
	for (const { startMs, durationMs, tokens } of pages) {
		lines.push({
			firstWordIndex: nextWordIndex,
			startMs,
			durationMs,
			tokens: tokens.map((token) => ({
				...token,
				text: token.text.trimStart(),
			})),
		});
		nextWordIndex += tokens.length;
	}
	return lines;
}
