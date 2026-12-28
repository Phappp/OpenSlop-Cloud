import { getElementBodyText } from "@/lib/canvas/osml-serializer";
// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { Editable, type RenderElementProps } from "slate-react";
import type { ContentElement } from "@/lib/canvas/types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { content } from "@/app/components/canvas/__tests__/fixtures";
import { click, mountOnCanvas } from "@/app/components/canvas/__tests__/_mount";
import type { AssetResult } from "@/lib/connectors/types";
import { act } from "react";
import { decorateSpeech, SpeechLeaf } from "../speech-cue";
import { ElementPrompt } from "../element-input";

let result: AssetResult | null = null;
vi.mock("../element-generation-context", () => ({
	useElementGeneration: () => ({ result }),
}));

const upload = (imageUrl: string): AssetResult => ({
	imageUrl,
	durationSec: 0,
	uploaded: true,
});

const UNLOCK = "button";

let canvas: ReturnType<typeof mountOnCanvas>;

function mount(shown: AssetResult | null = null) {
	canvas = mountOnCanvas([content("image", "i", "a red fox")]);
	return show(shown);
}

function show(shown: AssetResult | null) {
	result = shown;
	const renderElement = ({
		attributes,
		children,
		element,
	}: RenderElementProps) => (
		<div {...attributes}>
			<ElementPrompt element={element as ContentElement}>
				{children}
			</ElementPrompt>
		</div>
	);
	return canvas.render(
		<TooltipProvider>
			<Editable
				decorate={decorateSpeech}
				renderLeaf={SpeechLeaf}
				renderElement={renderElement}
			/>
		</TooltipProvider>,
	);
}

const lockedPrompt = () =>
	document.body.querySelector('[contenteditable="false"]');
const unlockButton = () =>
	Array.from(document.body.querySelectorAll(UNLOCK)).find(
		(button) => button.textContent === "Unlock",
	);

afterEach(() => canvas.unmount());

describe("ElementPrompt", () => {
	it("leaves a generated element's prompt editable, with no lock", async () => {
		await mount({ imageUrl: "fox.png", durationSec: 0 });

		expect(lockedPrompt()).toBeNull();
		expect(unlockButton()).toBeUndefined();
		expect(document.body.textContent).toContain("a red fox");
	});

	it("locks an uploaded element's prompt and says why", async () => {
		await mount(upload("fox.png"));

		expect(lockedPrompt()?.textContent).toContain("a red fox");
		expect(unlockButton()).toBeDefined();
	});

	it("unlocks for editing from the lock, with the caret at the prompt's end", async () => {
		await mount(upload("fox.png"));

		await click(UNLOCK);

		expect(lockedPrompt()).toBeNull();
		expect(unlockButton()).toBeUndefined();
		expect(canvas.editor.selection?.anchor).toEqual({
			path: [0, 0],
			offset: "a red fox".length,
		});
	});

	it("stays unlocked while the same upload re-renders", async () => {
		await mount(upload("fox.png"));
		await click(UNLOCK);

		await show(upload("fox.png"));

		expect(lockedPrompt()).toBeNull();
	});

	it("locks again when a different file is uploaded over the unlocked one", async () => {
		await mount(upload("fox.png"));
		await click(UNLOCK);

		await show(upload("wolf.png"));

		expect(lockedPrompt()).not.toBeNull();
		expect(unlockButton()).toBeDefined();
	});
});

it("limits delivery to a backwards selection and clears it", async () => {
	canvas = mountOnCanvas([content("speech", "s", "Bạn chờ.")]);
	await show(null);
	const choose = async (index: number, value: string) => {
		const picker = document.querySelectorAll("select")[index];
		await act(async () => {
			picker.value = value;
			picker.dispatchEvent(new Event("change", { bubbles: true }));
		});
	};
	expect(document.querySelector("select")?.value).toBe("neutral");
	await act(async () => {
		canvas.editor.select({
			anchor: { path: [0, 0], offset: 7 },
			focus: { path: [0, 0], offset: 4 },
		});
	});
	await choose(0, "contemplative");
	const body = () =>
		getElementBodyText(canvas.editor.children[0] as ContentElement);
	expect(body()).toBe("Bạn [tone=contemplative]chờ[/tone].");
	expect(canvas.editor.string([0])).toBe("Bạn chờ.");
	await choose(0, "neutral");
	expect(body()).toBe("Bạn chờ.");
	expect(canvas.editor.string([0]).trim()).toBe("Bạn chờ.");
});
it("colors each cue separately and stops the highlighted phrase at the sentence boundary", () => {
	const line = "[sigh] Bạn chờ. Trời tối. [surprise-oh] Ai đó?";
	const ranges = decorateSpeech([content("speech", "s", line), [0]]);
	const phrases = ranges.filter((r) => "spokenCue" in r);
	expect(
		phrases.map((r) => line.slice(r.anchor.offset, r.focus.offset).trim()),
	).toEqual(["Bạn chờ.", "Ai đó?"]);
	expect(phrases[0].color).not.toBe(phrases[1].color);
	expect(decorateSpeech([content("speech", "a", "Trời tối."), [0]])).toEqual(
		[],
	);
});
