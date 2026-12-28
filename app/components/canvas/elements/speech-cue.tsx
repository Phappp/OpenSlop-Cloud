import { useState } from "react";
import { Editor, Range, Transforms, Text, type NodeEntry } from "slate";
import {
	ReactEditor,
	useSlateStatic,
	useSlateSelector,
	useReadOnly,
	type RenderLeafProps,
} from "slate-react";
import { mergeAttrs } from "@/lib/canvas/editor-ops";
import { TTS_EMOTIONS } from "@/lib/connectors/tts/enums";
import { omniVoiceEmotionInstruction } from "@/lib/voice-cues";
import { cuePattern, cues } from "@/lib/voice-cues";
import type { ContentElement } from "@/lib/canvas/types";

const tones: Record<keyof typeof cues, string> = {
	laughter: "#166534",
	sigh: "#475569",
	"confirmation-en": "#0f766e",
	"question-en": "#1d4ed8",
	"question-ah": "#6d28d9",
	"question-oh": "#4338ca",
	"question-ei": "#0369a1",
	"question-yi": "#86198f",
	"surprise-ah": "#c2410c",
	"surprise-oh": "#be123c",
	"surprise-wa": "#a16207",
	"surprise-yo": "#b91c1c",
	"dissatisfaction-hnn": "#78350f",
};
export function decorateSpeech([node, path]: NodeEntry) {
	if (!("type" in node) || node.type !== "speech") return [];
	return node.children.flatMap((child, i) => {
		if (!Text.isText(child)) return [];
		const p = path.concat(i);
		const matches = Array.from(child.text.matchAll(cuePattern()));
		return matches.flatMap((m, j) => {
			const start = m.index + m[0].length;
			const color = tones[m[1] as keyof typeof cues];
			const range = (from: number, to: number) => ({
				anchor: { path: p, offset: from },
				focus: { path: p, offset: to },
				color,
			});
			const explicit = child.text
				.slice(start, matches[j + 1]?.index)
				.match(/^\[([^\[\]\n]+)\]/u);
			if (explicit)
				return [
					{ ...range(m.index, start), cueOffset: m.index, scope: explicit[1] },
					{
						...range(start, start + explicit[0].length),
						spokenCue: true,
						scope: explicit[1],
					},
				];
			const phrase = child.text
				.slice(start, matches[j + 1]?.index)
				.match(/^\s*[^.!?。！？]+[.!?。！？]*/u)?.[0];
			return [
				{ ...range(m.index, start), cueOffset: m.index },
				...(phrase?.trim()
					? [{ ...range(start, start + phrase.length), spokenCue: true }]
					: []),
			];
		});
	});
}
const delivery: Record<string, [string, string]> = {
	mysterious: ["Bí ẩn", "#5344ad"],
	contemplative: ["Suy tư", "#30598f"],
	surprised: ["Bất ngờ", "#b3400b"],
	disappointed: ["Thất vọng", "#655065"],
	curious: ["Tò mò", "#086991"],
	skeptical: ["Hoài nghi", "#812bbc"],
	frustrated: ["Bực bội", "#98372f"],
	amazed: ["Kinh ngạc", "#ac2260"],
	tired: ["Mệt mỏi", "#475569"],
	alarmed: ["Hoảng hốt", "#bb1736"],
	sad: ["Buồn", "#2749ad"],
	grateful: ["Biết ơn", "#19713c"],
	anticipation: ["Mong đợi", "#905900"],
	calm: ["Bình thản", "#07685e"],
	happy: ["Vui vẻ", "#21702b"],
	excited: ["Hào hứng", "#ae4100"],
};
export function deliveryTone(element: ContentElement) {
	if (element.children.some((c) => Text.isText(c) && c.tone)) return;
	const value = element.generationAttributes?.emotion;
	if (element.type !== "speech" || !value || value === "neutral") return;
	const [label, color] = Object.hasOwn(delivery, value)
		? delivery[value]
		: [value, "#694584"];
	return { value, label, color };
}

export function SpeechDelivery({ element }: { element: ContentElement }) {
	const editor = useSlateStatic();
	const readOnly = useReadOnly();
	const tone = deliveryTone(element);
	const selection = useSlateSelector((e) => {
		const r = e.selection;
		return r &&
			Editor.hasPath(e, r.anchor.path) &&
			Editor.parent(e, r.anchor)[0] === element
			? r
			: null;
	});
	const [held, setHeld] = useState<Range | null>(null);
	const active = held ?? selection;
	const selected = active && Range.isExpanded(active) ? active : null;
	const valid =
		!selected ||
		[selected.anchor, selected.focus].every(
			(point) =>
				Editor.hasPath(editor, point.path) &&
				Editor.parent(editor, point)[0] === element,
		);
	const scoped = element.children.some((c) => Text.isText(c) && c.tone);
	const scope = selected ? "Giọng vùng chọn" : "Giọng cả đoạn";
	const values =
		selected && valid
			? new Set(
					Array.from(
						Editor.nodes(editor, { at: selected, match: Text.isText }),
						([node]) => (Text.isText(node) ? node.tone : undefined),
					),
				)
			: null;
	const current = values?.size === 1 ? [...values][0] : undefined;
	const value = selected
		? (current ?? "")
		: scoped
			? ""
			: (tone?.value ?? "neutral");
	const label = selected
		? current && Object.hasOwn(delivery, current)
			? delivery[current][0]
			: "Chọn sắc thái"
		: scoped
			? "Theo từng cụm"
			: (tone?.label ?? "Trung tính");
	function apply(emotion: string) {
		if (!valid || !emotion) return;
		const path = ReactEditor.findPath(editor, element);
		Editor.withoutNormalizing(editor, () => {
			const options = {
				at: selected ?? path,
				match: Text.isText,
				split: !!selected,
			};
			if (selected && emotion !== "neutral")
				Transforms.setNodes(editor, { tone: emotion }, options);
			else Transforms.unsetNodes(editor, "tone", options);
			mergeAttrs(editor, element.id, {
				emotion: selected ? "neutral" : emotion,
			});
		});
		setHeld(null);
	}
	if (readOnly && !tone && !scoped) return null;
	return (
		<div
			contentEditable={false}
			className={
				tone || scoped
					? "mb-1 flex"
					: "absolute bottom-full right-1 z-20 " +
						(active
							? "flex"
							: "hidden group-focus-within/voice:flex group-hover/voice:flex")
			}
		>
			<label
				className="relative inline-flex cursor-pointer items-center gap-1 rounded-md border border-current/20 bg-background px-2 py-1 text-xs font-medium shadow-sm select-none focus-within:ring-2 focus-within:ring-ring"
				style={{ color: tone?.color }}
				title={
					selected
						? "Chỉ áp dụng cho chữ đã chọn. Tạo lại voice để nghe."
						: "Bôi đen để chỉnh riêng một cụm. Chọn ở đây sẽ thay toàn bộ sắc thái trong đoạn."
				}
			>
				{scope} · {label}
				{!readOnly && (
					<>
						<span aria-hidden>⌄</span>
						<select
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
							aria-label={scope}
							disabled={!valid}
							value={value}
							onPointerDown={() => setHeld(selection)}
							onBlur={() => setHeld(null)}
							onChange={(e) => apply(e.target.value)}
						>
							<option value="" disabled>
								{label}
							</option>
							<option value="neutral">Trung tính (bỏ sắc thái)</option>
							{tone && !Object.hasOwn(delivery, tone.value) && (
								<option value={tone.value}>{tone.label}</option>
							)}
							{(
								[
									["low pitch", "Trầm"],
									["moderate pitch", "Vừa"],
									["high pitch", "Cao"],
								] as const
							).map(([pitch, label]) => (
								<optgroup label={label} key={pitch}>
									{TTS_EMOTIONS.filter(
										(key) =>
											Object.hasOwn(delivery, key) &&
											omniVoiceEmotionInstruction(key) === pitch,
									).map((key) => (
										<option key={key} value={key}>
											{delivery[key][0]}
										</option>
									))}
								</optgroup>
							))}
						</select>
					</>
				)}
			</label>
		</div>
	);
}
export function SpeechLeaf({
	attributes,
	children,
	leaf,
	text,
}: RenderLeafProps) {
	const editor = useSlateStatic();
	const readOnly = useReadOnly();
	const {
		cueOffset: offset,
		spokenCue,
		scope,
		color,
	} = leaf as {
		cueOffset?: number;
		spokenCue?: boolean;
		scope?: string;
		color?: string;
	};
	if (leaf.tone && omniVoiceEmotionInstruction(leaf.tone)) {
		const [name, ink] = Object.hasOwn(delivery, leaf.tone)
			? delivery[leaf.tone]
			: [leaf.tone, "#694584"];
		return (
			<span
				{...attributes}
				title={name}
				className="rounded-sm"
				style={{ color: ink, backgroundColor: ink + "22" }}
			>
				{children}
			</span>
		);
	}
	if (spokenCue)
		return (
			<span
				{...attributes}
				style={{ color }}
				className={
					scope
						? "rounded bg-white/90"
						: "rounded bg-white/90 before:content-['['] after:content-[']']"
				}
			>
				{children}
			</span>
		);
	if (offset === undefined || readOnly)
		return <span {...attributes}>{children}</span>;
	const label = cues[leaf.text.slice(1, -1) as keyof typeof cues];
	return (
		<span
			{...attributes}
			style={{ color }}
			className="relative whitespace-nowrap rounded bg-white px-1 font-semibold"
		>
			<span contentEditable={false} className="select-none">
				{label?.split(" ")[0]}
				<button
					type="button"
					title="Xóa hiệu ứng âm thanh cũ"
					aria-label={"Xóa " + label}
					className="absolute inset-0 cursor-pointer"
					onClick={() => {
						const path = ReactEditor.findPath(editor, text);
						const at = {
							anchor: { path, offset },
							focus: { path, offset: offset + leaf.text.length },
						};
						if (Editor.string(editor, at) !== leaf.text) return;
						if (scope) {
							at.focus.offset += scope.length + 2;
							if (Editor.string(editor, at) === leaf.text + "[" + scope + "]")
								Transforms.insertText(editor, scope, { at });
						} else {
							if (
								(offset === 0 || text.text[offset - 1] === " ") &&
								text.text[at.focus.offset] === " "
							)
								at.focus.offset++;
							Transforms.delete(editor, { at });
						}
						ReactEditor.focus(editor);
					}}
				/>
			</span>
			{children}
		</span>
	);
}
