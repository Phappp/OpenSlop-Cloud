import { expect, it } from "vitest";
import { sceneReferences } from "../scene-references";

it("does not add a cast or props to an empty view", () => {
	const result = sceneReferences({
		prompt: "Empty landscape, no people",
		characterAssets: [
			{ name: "Protagonist", avatarUrl: "hero" },
			{ name: "Rice Sack", avatarUrl: "sack" },
		],
		referenceImages: ["hero", "sack", "/library/nox-single.png", "valley"],
	});
	expect(result.urls).toEqual(["valley"]);
	expect(result.prompt).toBe("Empty landscape, no people");
});
it("allows a prop close-up without Nox", () => {
	const result = sceneReferences({
		prompt: "Close-up of {{Lantern}}, no people",
		characterAssets: [
			{ name: "Lantern", avatarUrl: "lamp" },
			{ name: "Protagonist", avatarUrl: "hero" },
		],
	});
	expect(result.urls).toEqual(["lamp"]);
	expect(result.prompt).not.toContain("clothing");
});
it("keeps a carried sack clear of the legs only during interaction", () => {
	expect(
		sceneReferences({ prompt: "{{Protagonist}} holding a rice sack" }).prompt,
	).toContain("above ground");
	expect(sceneReferences({ prompt: "Rice sack on the floor" }).prompt).toBe(
		"Rice sack on the floor",
	);
});

it("keeps named assets before inherited images and deduplicates the location", () => {
	const result = sceneReferences({
		prompt: "{{Tower}} and {{Protagonist}}",
		characterAssets: [
			{ name: "Tower", avatarUrl: "tower" },
			{ name: "Protagonist", avatarUrl: "hero" },
		],
		referenceImages: ["tower", "prop", "extra"],
	});
	expect(result.urls).toEqual(["hero", "tower", "prop"]);
	expect(result.prompt).toContain("Tower (image 2)");
});
it.each([
	["Inside the cabin", "interior"],
	["on deck", "overlook"],
	["at the foot", "exterior"],
])("selects the matching view for %s", (prompt, view) => {
	const url = (v: string) =>
		"/reference-library/watchtower-365-days/watchtower-" + v + ".png";
	expect(
		sceneReferences({
			prompt,
			referenceImages: ["exterior", "interior", "overlook"].map(url),
		}).urls,
	).toEqual([url(view)]);
});

it.each([
	"holding a lamp. A sack rests on the floor",
	"carrying a rice sack on his shoulder",
	"looking at a sack on the ground",
])("avoids inventing a hanging sack for %s", (action) => {
	expect(
		sceneReferences({ prompt: "{{Protagonist}} " + action }).prompt,
	).not.toContain("above ground");
});

it.each(["interior", "overlook", "exterior"])(
	"preserves a named 30-day %s location without duplicate references",
	(view) => {
		const url =
			"/reference-library/watchtower-30-days/watchtower-" + view + ".png";
		for (const referenceImages of [[], [url]]) {
			const shot = sceneReferences({
				prompt: "{{Tháp gỗ}} in daylight",
				characterAssets: [{ name: "Tháp gỗ", avatarUrl: url }],
				referenceImages,
			});
			expect(shot.urls).toEqual([url]);
			expect(shot.prompt).toContain(
				"Image 1 defines the " + view + " timber layout only",
			);
			expect(shot.bindings[0].role).toBe("environment");
		}
	},
);
