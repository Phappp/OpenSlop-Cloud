import { expect, it } from "vitest";
import { element, scene, words } from "@/lib/render/__tests__/_script";
import { pacingFeedback, illustrationPlan } from "../tools/pacing-feedback";

const still = () => element("image", "Signal", { motion: "none" });
const speech = (n: number) => element("speech", words(n));

it("rejects music and sound in Last Signal scenes", () => {
	const report = pacingFeedback([
		scene(element("music", "bed"), still(), speech(10)),
		scene(element("sound", "wind"), still(), speech(5)),
	]);
	expect(report).toContain("music or sound element");
});

it("identifies zoom, long narration and stacked images by scene", () => {
	const report = pacingFeedback([
		scene(still(), speech(8)),
		scene(element("image", "Radio", { motion: "pushIn" }), speech(23)),
		scene(still(), still(), speech(7)),
	]);
	expect(report).toContain("Scene 2: camera motion, 23 words");
	expect(report).toContain("Scene 3: expected one image");
	expect(report).not.toContain("Scene 1:");
});

it("does not flag an unfinished silent canvas", () => {
	expect(pacingFeedback([scene(still())])).toBe("");
});

it("plans from recorded durations, action changes and holds across templates", () => {
	const nodes = [
		scene(still(), speech(5)),
		scene(still(), speech(5)),
		scene(speech(3)),
	];
	const plan = illustrationPlan(nodes, "auto", () => 12);
	expect(plan).toContain("36.0s speech (3 clips measured)");
	expect(plan).toContain("Repeated prompt in scenes: 2");
	expect(plan).toContain("No visual in spoken scenes: 3");
	expect(plan).toContain("Review long holds: 1, 2");
	const action = scene(
		element("image", "{{Anna}} turns then reveals the key"),
		speech(4),
	);
	expect(illustrationPlan([action], "auto", () => undefined)).toContain(
		"about 2 distinct",
	);
});
