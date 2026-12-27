import { asset } from "@/lib/canvas/__tests__/_assets";
import { expect, it } from "vitest";
import { element, scene } from "@/lib/render/__tests__/_script";
import { noxSimpleStory } from "@/lib/templates/data/nox-simple-story";
import { sceneImageFeedback } from "../tools/scene-image-feedback";

const still = (text: string) => element("image", text, { motion: "none" });

it("identifies the exact shot and preserves a Vietnamese narration", () => {
	const nodes = [
		scene(element("speech", "Trời đã tối.")),
		scene(
			still("Wide aerial view at dusk. No people."),
			still("{{Protagonist}} holding a sack. No people."),
		),
	];
	const before = JSON.stringify(nodes);
	const review = sceneImageFeedback(nodes);
	expect(review).toContain("Scene 2 image 2");
	expect(review).toContain("contact point");
	expect(review).toContain("empty view");
	expect(review).toContain("framing");
	expect(review).toContain("light");
	expect(review).not.toContain("Scene 1");
	expect(JSON.stringify(nodes)).toBe(before);
});

it("accepts the template examples including people-free shots", () => {
	const shots = [
		...noxSimpleStory.exampleText.matchAll(/<image[^>]*>(.*?)<\/image>/g),
	];
	expect(shots).toHaveLength(3);
	expect(sceneImageFeedback(shots.map((m) => scene(still(m[1]))))).toBe("");
});

it("accepts a deliberate grip and a grounded object", () => {
	expect(
		sceneImageFeedback([
			scene(
				still(
					"Medium shot at dawn. One person holding a rope in her left hand. A sack rests on the ground.",
				),
			),
		]),
	).toBe("");
});

it("checks a location across cutaways and respects explicit time jumps", () => {
	const tower = asset("asset_location", { name: "Tower" });
	const start = scene(still("Wide {{Tower}} winter morning, snowfall."));
	const insert = scene(still("Detail of a clock in warm light."));
	const end = scene(still("Wide {{Tower}} summer night, clear sky."));
	const review = sceneImageFeedback([tower, start, insert, end]);
	expect(review).toContain("weather at Tower against scene 1");
	expect(review).toContain("season at Tower");
	expect(review).toContain("time at Tower");
	expect(
		sceneImageFeedback([
			tower,
			start,
			scene(still("Months later, wide {{Tower}} summer night, clear sky.")),
		]),
	).toBe("");
	const harbor = asset("asset_location", { name: "Harbor" });
	const cut = scene(still("Wide {{Harbor}} summer night, clear sky."));
	expect(sceneImageFeedback([tower, harbor, start, cut])).toBe("");
	expect(sceneImageFeedback([tower, start, cut])).toContain(
		"unknown visual asset Harbor",
	);
});
