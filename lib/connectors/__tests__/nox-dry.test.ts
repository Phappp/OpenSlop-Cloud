import { parseOSML } from "@/lib/canvas/osml-stream-parser";
import { expect, it } from "vitest";
import { asset, references } from "@/lib/canvas/__tests__/_assets";
import { element } from "@/lib/render/__tests__/_script";
import { sceneReferences } from "@/lib/vastai/scene-references";
import { createCharacterAssetsPlugin } from "../plugins/character-assets";
import { noxView } from "../nox-view";
import { dependenciesOf, pluginCtx } from "./_state-ctx";

const stock = ["exterior", "interior", "overlook"].map(
	(v) => "/reference-library/watchtower-365-days/watchtower-" + v + ".png",
);
const tower = {
	name: "Watchtower",
	avatarUrl: "http://localhost/storage/watchtower-exterior.png",
};
it("uses a writer-selected Nox angle before inference and consumes the attribute", async () => {
	const [shot] = parseOSML(
		'<image noxView="side">{{Protagonist}} sits.</image>',
	);
	const plugin = createCharacterAssetsPlugin({ voices: false });
	const result = await plugin.beforeGenerate?.(
		{ ...shot.generationAttributes, prompt: "{{Protagonist}} sits." },
		pluginCtx({
			dependencies: {
				"Protagonist's image": {
					imageUrl: "/reference-library/watchtower-365-days/nox-single.png",
					durationSec: 0,
				},
			},
		}),
	);
	expect(result?.characterAssets?.[0]?.avatarUrl).toMatch(/nox\/side.png$/);
	expect(result).not.toHaveProperty("noxView");
});

it("omits unrelated stock settings and respects a selected interior overlooking a deck", () => {
	expect(
		sceneReferences({
			prompt: "Close-up of a radio, no people",
			referenceImages: stock,
		}).urls,
	).toEqual([]);
	expect(
		sceneReferences({
			prompt: "{{Watchtower}} window facing the deck",
			characterAssets: [tower],
			referenceImages: [stock[1]],
		}).urls,
	).toEqual([stock[1]]);
});
it.each([
	["on the hill", tower.avatarUrl],
	["on the deck", stock[2]],
	["on the cabin floor", stock[1]],
])("chooses one location %s", (cue, url) => {
	const r = sceneReferences({
		prompt: "{{Watchtower}} " + cue,
		characterAssets: [tower],
		referenceImages: stock,
	});
	expect(r.urls).toEqual([url]);
	expect(r.prompt).toContain("Watchtower (image 1)");
});

it.each([
	["walking away", "back"],
	["staring at the orange horizon", "back"],
	["sweeps dust", "side"],
	["sits wrapped in a blanket", "three-quarter"],
	["front view, sweeps", "front"],
])("infers viewpoint for %s", (prompt, view) => {
	expect(noxView(prompt)).toBe(view);
});

it("matches a placed prop in an older template, excluding negations", async () => {
	const plugin = createCharacterAssetsPlugin({ voices: false });
	const sack = asset("asset_prop", { name: "Rice Sack" });
	const canvas = [sack, references(...stock)];
	const text =
		"{{Protagonist}} near {{Watchtower}}. A tied rice sack sits on grass.";
	const deps = (prompt: string) =>
		dependenciesOf(plugin, element("image", prompt), canvas);
	expect(deps(text)).toEqual({ "placed prop: Rice Sack": sack.id });
	expect(deps(text.replace("A tied", "No"))).toEqual({});
	if (!plugin.beforeGenerate) throw new Error("Missing hook");
	const params = await plugin.beforeGenerate(
		{ prompt: text },
		pluginCtx({
			dependencies: {
				"placed prop: Rice Sack": { imageUrl: "sack", durationSec: 0 },
				"Protagonist's image": { imageUrl: "hero", durationSec: 0 },
				"Watchtower's image": { imageUrl: tower.avatarUrl, durationSec: 0 },
			},
		}),
	);
	const result = sceneReferences({ ...params, referenceImages: stock });
	expect(result.urls).toEqual(["hero", tower.avatarUrl, "sack"]);
	expect(result.prompt).toContain("Rice Sack (image 3)");
});

it("declares and resolves a tagged prop as a visual reference", async () => {
	const plugin = createCharacterAssetsPlugin({ voices: false });
	const protagonist = asset("asset_avatar", { name: "Protagonist" });
	const location = asset("asset_location", { name: "Watchtower" });
	const sack = asset("asset_prop", { name: "Rice Sack" });
	const canvas = [protagonist, location, sack, references(...stock)];
	const prompt =
		"{{Protagonist}} stands beside {{Watchtower}}. {{Rice Sack}} sits on the grass.";
	const deps = dependenciesOf(plugin, element("image", prompt), canvas);

	expect(deps).toMatchObject({
		"Protagonist's image": protagonist.id,
		"Watchtower's image": location.id,
		"Rice Sack's image": sack.id,
	});
	if (!plugin.beforeGenerate) throw new Error("Missing hook");
	const params = await plugin.beforeGenerate(
		{ prompt },
		pluginCtx({
			dependencies: {
				"Protagonist's image": { imageUrl: "hero", durationSec: 0 },
				"Watchtower's image": { imageUrl: "tower", durationSec: 0 },
				"Rice Sack's image": { imageUrl: "sack", durationSec: 0 },
			},
		}),
	);

	expect(params.characterAssets?.map((asset) => asset.name)).toEqual([
		"Protagonist",
		"Watchtower",
		"Rice Sack",
	]);
	const result = sceneReferences({ ...params, referenceImages: stock });
	expect(result.urls).toEqual(["hero", "tower", "sack"]);
	expect(result.prompt).toContain("Rice Sack (image 3)");
});
