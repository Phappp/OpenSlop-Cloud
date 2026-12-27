import { it, expect } from "vitest";
import {
	createPortableProject,
	parsePortableProject,
	storyScript,
} from "../portable";
import { deserializeWithScenes } from "../serialize";
it("transfers only prompt and speech in scene order", () => {
	const nodes = deserializeWithScenes(
		'<asset_prop name="Radio">green</asset_prop>\n--- Scene 1 ---\n<image>{{Radio}}</image><speech>Ngày một</speech>\n--- Scene 2 ---\n<image>A</image><image>B</image><speech>C</speech>',
	);
	const data = createPortableProject(nodes);
	expect(data).toEqual([
		{ imagePrompt: "{{Radio}}", voiceLine: "Ngày một" },
		{ imagePrompt: ["A", "B"], voiceLine: "C" },
	]);
	const script = storyScript(
		parsePortableProject(JSON.parse(JSON.stringify(data))),
		nodes,
	);
	expect(script).toContain("asset_prop");
	expect(createPortableProject(deserializeWithScenes(script))).toEqual(data);
});
it("rejects extra or missing fields", () => {
	for (const item of [
		{ imagePrompt: "a" },
		{ imagePrompt: "a", voiceLine: "b", id: 1 },
	])
		expect(() => parsePortableProject([item])).toThrow();
});
