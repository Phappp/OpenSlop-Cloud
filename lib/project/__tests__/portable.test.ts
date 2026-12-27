import { cues, spokenText, voiceInput } from "@/lib/voice-cues";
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

it("preserves all cues across JSON and OSML but omits them from captions", () => {
	for (const key of Object.keys(cues)) {
		const voiceLine = "Bạn nghe thấy [" + key + "] tiếng ai?";
		const data = [{ imagePrompt: "[sigh]", voiceLine }];
		expect(
			createPortableProject(
				deserializeWithScenes(
					storyScript(
						parsePortableProject(JSON.parse(JSON.stringify(data))),
						[],
					),
				),
			),
		).toEqual(data);
		expect(spokenText(voiceLine)).toBe("Bạn nghe thấy tiếng ai?");
	}
	expect(spokenText("[sigh]")).toBe("");
	expect(spokenText("[radio]")).toBe("[radio]");
});

it("round trips scoped cues without reading bracket syntax", () => {
	const voiceLine =
		"Bạn [sigh][chờ rất lâu], rồi [surprise-oh][nghe tiếng bước chân].";
	const data = [{ imagePrompt: "A", voiceLine }];
	expect(
		createPortableProject(
			deserializeWithScenes(storyScript(parsePortableProject(data), [])),
		),
	).toEqual(data);
	expect(voiceInput(voiceLine)).toBe(
		"Bạn [sigh] chờ rất lâu, rồi [surprise-oh] nghe tiếng bước chân.",
	);
	expect(spokenText(voiceLine)).toBe(
		"Bạn chờ rất lâu, rồi nghe tiếng bước chân.",
	);
});
