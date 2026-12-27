import { Editor, Path, Transforms, Text, type NodeEntry, Range } from "slate";
import {
	ReactEditor,
	useSlateStatic,
	useSlateSelector,
	useReadOnly,
	type RenderLeafProps,
} from "slate-react";
import { useState } from "react";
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
function Picker({
	value = "",
	change,
	remember,
}: {
	value?: string;
	change: (s: string) => void;
	remember?: () => void;
}) {
	return (
		<select
			aria-label={value ? "Đổi hoặc xóa " + value : "Chèn cảm xúc"}
			title={value || "Chèn cảm xúc"}
			className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
			value={value}
			onPointerDown={remember}
			onFocus={remember}
			onChange={(e) => change(e.target.value)}
		>
			<option value="" disabled>
				Chèn cảm xúc
			</option>
			{Object.entries(cues).map(([k, label]) => (
				<option key={k} value={"[" + k + "]"}>
					{label} [{k}]
				</option>
			))}
			{value && <option value="remove">Xóa thẻ</option>}
		</select>
	);
}

export function InsertCue({ element }: { element: ContentElement }) {
	const editor = useSlateStatic();
	const readOnly = useReadOnly();
	const [held, setHeld] = useState<Range | null>(null);
	const selection = useSlateSelector((e) => {
		const r = e.selection;
		if (!r || Range.isCollapsed(r) || !Path.equals(r.anchor.path, r.focus.path))
			return null;
		return Editor.parent(e, r.anchor)[0] === element ? r : null;
	});
	const active = held ?? selection;
	if (
		readOnly ||
		!active ||
		!Editor.hasPath(editor, active.anchor.path) ||
		Editor.parent(editor, active.anchor)[0] !== element
	)
		return null;
	const [from, to] = Range.edges(active);
	const raw = Editor.string(editor, active);
	const phrase = raw.trim();
	if (!phrase || /[\[\]\n]/u.test(phrase)) return null;
	const anchor = { ...from, offset: from.offset + raw.indexOf(phrase) };
	const focus = { ...to, offset: anchor.offset + phrase.length };
	const at = { anchor, focus };
	if (
		decorateSpeech([element, Path.parent(anchor.path)]).some(
			(r) =>
				Path.equals(r.anchor.path, anchor.path) &&
				r.anchor.offset < focus.offset &&
				r.focus.offset > anchor.offset,
		)
	)
		return null;
	return (
		<span
			contentEditable={false}
			onBlur={() => setHeld(null)}
			className="absolute right-1 bottom-full z-20 rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-md select-none"
		>
			+ Cảm xúc
			<Picker
				remember={() => setHeld(active)}
				change={(tag) => {
					setHeld(null);
					if (Editor.string(editor, at) !== phrase) return;
					Transforms.insertText(editor, tag + "[" + phrase + "]", { at });
					ReactEditor.focus(editor);
				}}
			/>
		</span>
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
				<Picker
					value={leaf.text}
					change={(tag) => {
						const path = ReactEditor.findPath(editor, text);
						const at = {
							anchor: { path, offset },
							focus: { path, offset: offset + leaf.text.length },
						};
						if (Editor.string(editor, at) !== leaf.text) return;
						if (tag === "remove" && scope) {
							at.focus.offset += scope.length + 2;
							if (Editor.string(editor, at) === leaf.text + "[" + scope + "]")
								Transforms.insertText(editor, scope, { at });
						} else if (tag === "remove") {
							if (
								(offset === 0 || text.text[offset - 1] === " ") &&
								text.text[at.focus.offset] === " "
							)
								at.focus.offset++;
							Transforms.delete(editor, { at });
						} else Transforms.insertText(editor, tag, { at });
						ReactEditor.focus(editor);
					}}
				/>
			</span>
			{children}
		</span>
	);
}
