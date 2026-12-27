import { expect, it } from "vitest";
import sharp from "sharp";
import { noxAvatar, noxAvatarForShot, noxFolder } from "../nox-view";
import { createCharacterAssetsPlugin } from "../plugins/character-assets";
import { sceneReferences } from "@/lib/vastai/scene-references";
import { pluginCtx } from "./_state-ctx";

it.each([
	["front view", "front"],
	["front view with light from behind", "front"],
	["three-quarter profile", "three-quarter"],
	["side view", "side"],
	["back view looking up", "back"],
	["facial close-up", "close-up"],
	["three-quarter profile, chin raised, eyes looking up", "looking-up"],
	["ngước nhìn", "looking-up"],
])(
	"routes %s to one decodable PNG and keeps the environment",
	async (cue, angle) => {
		const prompt = "{{Protagonist}} " + cue;
		const plugin = createCharacterAssetsPlugin({ voices: false });
		if (!plugin.beforeGenerate) throw new Error("Missing image hook");
		const params = await plugin.beforeGenerate(
			{ prompt },
			pluginCtx({
				dependencies: {
					"Protagonist's image": { imageUrl: noxAvatar, durationSec: 0 },
				},
			}),
		);
		const file = noxFolder + angle + ".png";
		const url = params.characterAssets?.[0]?.avatarUrl;
		expect(url).toMatch(new RegExp(file + "$"));
		const result = sceneReferences({
			...params,
			referenceImages: [noxAvatar, "tower"],
		});
		expect(result.urls).toEqual([url, "tower"]);
		expect(result.prompt).toContain("Protagonist (image 1)");
		const decoded = await sharp("public" + file)
			.raw()
			.toBuffer({ resolveWithObject: true });
		expect(decoded.info.width).toBeGreaterThan(500);
	},
);
it("leaves custom artwork alone and excludes default views from empty shots", () => {
	expect(noxAvatarForShot("custom.png", "back view")).toBe("custom.png");
	expect(
		sceneReferences({
			prompt: "Landscape, no people",
			referenceImages: [noxFolder + "front.png", "sky"],
		}).urls,
	).toEqual(["sky"]);
});

it("passes only the writer-selected Nox angle when the project has an angle library", () => {
	const selected = noxFolder + "three-quarter.png";
	const result = sceneReferences({
		prompt: "{{Protagonist}} pauses and reacts to the signal.",
		characterAssets: [{ name: "Protagonist", avatarUrl: selected }],
		referenceImages: [
			noxAvatar,
			noxFolder + "three-quarter.png",
			noxFolder + "side.png",
			noxFolder + "back.png",
			"tower-exterior",
		],
	});
	expect(result.urls).toEqual([selected, "tower-exterior"]);
	expect(result.prompt).toContain("Protagonist (image 1)");
});

it.each(["front", "back", "side", "looking-up", "close-up", "three-quarter"])(
	"uses the selected winter %s only for the winter avatar",
	async (angle) => {
		const source = noxFolder + "winter/front.png";
		const path = noxAvatarForShot(source, "rear view", angle);
		expect(path).toBe(noxFolder + "winter/" + angle + ".png");
		expect((await sharp("public" + path).metadata()).format).toBe("png");
		expect(noxAvatarForShot("/custom/front.png", "rear view", angle)).toBe(
			"/custom/front.png",
		);
	},
);
