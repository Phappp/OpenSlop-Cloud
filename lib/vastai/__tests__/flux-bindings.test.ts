import { sceneReferences } from "../scene-references";
import { createCharacterAssetsPlugin } from "@/lib/connectors/plugins/character-assets";
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
	confirmedUpload,
	injectFlux,
	prepareFlux,
} from "@/lib/providers/image/vastai";
import { requireCloneRequest } from "@/lib/connectors/voice/clone-policy";
import { projectClone } from "@/lib/api/project-voice";
import { linkedShot } from "@/lib/connectors/plugins/character-assets";
const png = (file: string) =>
	"data:image/png;base64," +
	readFileSync("public/reference-library/" + file + ".png").toString("base64");
const urls = [
	"nox/side",
	"watchtower-365-days/watchtower-exterior",
	"watchtower-365-days/watchtower-interior",
].map(png);
it("requires the same named input in ComfyUI's upload acknowledgement", () => {
	expect(
		confirmedUpload(
			{ name: "ref.png", type: "input", subfolder: "" },
			"ref.png",
		),
	).toBe("ref.png");
	for (const receipt of [
		null,
		{ name: "other.png" },
		{ name: "ref.png", type: "output" },
		{ name: "ref.png", subfolder: "stale" },
	])
		expect(() => confirmedUpload(receipt, "ref.png")).toThrow();
});
it("keeps body and wide architecture instructions out of an empty insert", () => {
	const { prompt } = sceneReferences({
		prompt:
			"Simple 2D stickman winter storytelling, Close insert. No people. {{Radio}} on the desk in {{Room}}.",
		characterAssets: [
			{ name: "Room", role: "environment", avatarUrl: "room.png" },
			{ name: "Radio", role: "prop", avatarUrl: "radio.png" },
		],
	});
	expect(prompt).toContain("tight crop");
	expect(prompt).not.toMatch(
		/footwear|hand|limb|horizon|architecture|stickman/i,
	);
});
it("directs the winter rear view without asking for a face", () => {
	const { prompt } = sceneReferences({
		prompt: "{{Protagonist}} walks away.",
		characterAssets: [
			{
				name: "Protagonist",
				role: "identity",
				avatarUrl: "/reference-library/nox/winter/back.png",
			},
		],
	});
	expect(prompt).toContain("rear silhouette");
	expect(prompt).not.toContain("Match face");
});
it("isolates visible geometry and names each reference's role", () => {
	const { prompt } = sceneReferences({
		prompt:
			"Inside {{Room}} with {{Mai}}. Fixed scale: 12m timber tower, four X-braced posts, deck at 8m, 1.2m rail walkway, access ladder left. Cabin 5x5m.",
		characterAssets: [
			{ name: "Room", role: "environment", avatarUrl: "room.png" },
			{ name: "Mai", role: "identity", avatarUrl: "mai.png" },
		],
	});
	expect(prompt).not.toContain("X-braced");
	expect(prompt).toContain("Cabin 5x5m");
	expect(prompt).toContain("Image 1: one continuous location");
	expect(prompt).toContain("Image 2: one distinct person");
});
it("does not let interior measurements override an exterior shot", () => {
	const shot = sceneReferences({
		prompt:
			"Wide shot near {{Watchtower}}. Fixed scale: 12m timber tower, four X-braced posts, deck at 8m, 1.2m rail walkway, access ladder left. Cabin door on right seen from inside.",
		characterAssets: [
			{ name: "Watchtower", role: "environment", avatarUrl: "outside.png" },
		],
	});
	expect(shot.prompt).toContain("One timber watchtower");
	expect(shot.prompt).toContain("X-braced");
	expect(shot.prompt).not.toContain("enclosed cabin");
});
it("refuses conflicting voice instructions before invoking TTS", () => {
	const request = {
		provider: "omnivoice",
		model: "OmniVoice PyTorch",
		voiceId: "vietnamese-narrator-clone",
	};
	expect(requireCloneRequest(request)).toBe(request.voiceId);
	for (const overrides of [
		{ voiceId: "default" },
		{ voiceCloneProfileId: "other" },
		{ voice_mode: "design" },
		{ instruct: "new voice" },
		{ fallbackVoiceId: "other" },
		{ language: "en" },
	])
		expect(() => requireCloneRequest({ ...request, ...overrides })).toThrow();
});
const prepare = (prompt: string, referenceImages: string[]) =>
	prepareFlux({
		prompt,
		referenceImages,
		model: "FLUX.2 Klein 4B Distilled",
	} as Parameters<typeof prepareFlux>[0]);
it.each([0, 1, 2, 3])(
	"binds %i real PNG inputs to the pinned graph",
	async (n) => {
		const { workflow, inputs } = await prepare("Story scene", urls.slice(0, n));
		expect(inputs.map((i) => i.audit.nodeId)).toEqual(
			["76", "81", "83"].slice(0, n),
		);
		const names = inputs.map((_, i) => i + ".png");
		injectFlux(workflow, names);
		inputs.forEach(({ audit }, i) =>
			expect(workflow[audit.nodeId].inputs?.image).toBe(names[i]),
		);
		if (n) expect(() => injectFlux(workflow, names.slice(1))).toThrow();
		if (n > 1)
			expect(() =>
				injectFlux(
					workflow,
					names.map(() => "dup.png"),
				),
			).toThrow();
	},
);
it("fails before dispatch for missing tags and malformed data", async () => {
	await expect(prepare("{{Lost}}", [])).rejects.toThrow(/Lost/);
	await expect(
		prepare("test", ["data:image/png;base64,QQ=="]),
	).rejects.toThrow();
});
it("recovers legacy links without attaching negated props", () => {
	expect(
		linkedShot(
			"Shot 5 of a continuous Vietnamese survival story. Nox: No hat, radio or logo on his body. A lantern glows. Watchtower: wood.",
		),
	).toContain("{{Lantern}}");
});
const voice = (id: string, name = "Narrator", lang = "vi") =>
	'<asset_voice name="' +
	name +
	'" language="' +
	lang +
	'" provider="omnivoice" model="OmniVoice PyTorch" pickedVoiceId="' +
	id +
	'"></asset_voice>';
it("validates saved speaker identity and blocks conflicting clones", () => {
	const vi = voice("vietnamese-narrator-clone");
	expect(projectClone(vi, "vi")).toBe("vietnamese-narrator-clone");
	expect(() => projectClone(voice("design-vi-calm"), "vi")).toThrow();
	expect(() =>
		projectClone(
			vi +
				voice("foreign-narrator-clone", "B", "en") +
				'<speech name="Narrator">Một</speech><speech name="B">Hai</speech>',
		),
	).toThrow();
});
it("preserves independent scale anchors for two actors at different depths", async () => {
	const p = createCharacterAssetsPlugin({ voices: false });
	const result = await p.beforeGenerate?.(
		{ prompt: "{{Mai}} foreground, {{Lan}} at the door" },
		{
			reads: {
				"scale: Mai": "height 1; head 0.27",
				"scale: Lan": "height 0.8; head 0.25",
			},
			dependencies: {
				"Mai's image": { imageUrl: "mai.png", durationSec: 0 },
				"Lan's image": { imageUrl: "lan.png", durationSec: 0 },
			},
		},
	);
	if (!result) throw new Error("missing hook");
	const shot = sceneReferences(result);
	expect(shot.prompt).toContain("Mai = height 1");
	expect(shot.prompt).toContain("Lan = height 0.8");
	expect(shot.prompt).toContain("vanishing points");
	expect(shot.urls).toEqual(["mai.png", "lan.png"]);
	expect(
		await p.afterGenerate?.({ imageUrl: "new", durationSec: 0 }, {}),
	).toMatchObject({ visualReview: "pending" });
});
it("carries the same door height across exterior and interior", () => {
	const referenceImages = ["exterior", "interior"].map(
		(view) =>
			"/reference-library/watchtower-365-days/watchtower-" + view + ".png",
	);
	const outer = sceneReferences({
		prompt: "Wide exterior",
		referenceImages,
	}).prompt;
	const room = sceneReferences({
		prompt: "Interior shot",
		referenceImages,
	}).prompt;
	for (const p of [outer, room]) expect(p).toContain("door 1.15");
	expect(outer).toContain("roof 6");
	expect(room).toContain("desk 0.43");
});
