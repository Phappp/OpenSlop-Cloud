import { dedent } from "@/lib/dedent";
import type { TemplateInput } from "../templates";

export const noxSimpleStory = {
	id: "nox-simple-story",
	length: "5-10m",
	name: "Nox · Simple Story",
	promptPrefix: "A simple stickman story about",
	color: "#3B4652",
	style: {
		description:
			"Simple 2D stickman storytelling animation, bold clean black outlines, flat muted colors and very light cel shading. Keep each scene readable and uncluttered: one clear location, only essential details, a simple horizon or wall plane, restrained background detail, soft cinematic lighting, 16:9 composition, no baked-in captions or logos.",
	},
	referenceImages: [],
	characters: {
		Narrator: {
			gender: "masculine",
			age: "adult",
			language: "en",
			description:
				"Natural, intimate storyteller with restrained emotion and clear pacing.",
		},
		Protagonist: {
			description: "Nox, the recurring silent stickman protagonist",
			appearance:
				"Nox: round ivory face, short slightly messy black hair with a side-swept fringe, dark charcoal shirt, thin black stick limbs, black shoes. No hat, scarf, bag, phone, radio, logo or text.",
			avatar: "/reference-library/watchtower-365-days/nox-single.png",
		},
	},
	showcase: {
		image: "/reference-library/watchtower-365-days/nox-single.png",
		title: "Nox · Simple Stickman Story",
		description:
			"Simple, readable stickman storytelling with one persistent character reference and story-specific scene references only when needed.",
		examplePrompt: "surviving ten winter days without electricity",
	},
	guide: dedent`
		Choose one explicit character view when {{Protagonist}} appears: front view, three-quarter view, side view, back view, facial close-up or looking up. Keep the cue near the character tag. For a back view describe posture instead of facial detail. Never show a pose sheet.
		For consecutive shots of one location repeat its exact location tag when visible, the same landmark materials, season, weather and source of light. Use a short foreground detail and a distant silhouette for outdoor depth. Mark changes with time cues such as "the next morning" or "weeks later". Do not copy snow or darkness from a reference into a sunny scene.
		Compose each still as a short shot description: framing and viewpoint, visible subjects and their scale, one frozen action, location materials and light. Use negative space to separate silhouettes. Preserve structural details across views. For a wide shot keep the whole landmark in frame with room above it.
		For a solo shot say "one person" and identify {{Protagonist}} once. Do not turn a reference pose into a second figure. When observing a location, let hands rest and place any essential supplies on a support surface. If the story requires carrying them, describe the grip instead. Check each image prompt for contradictory physical states before generation.
		Choose the subject from each story beat. Use empty establishing shots, weather, light or a close-up of a clue when they tell the story better. Neither a character nor a prop is mandatory. Never tag off-screen assets. For an empty landscape specify "no people" and omit character tags.
		When Nox is visible, tag {{Protagonist}}, set exactly one matching noxView (front, three-quarter, side, back, close-up or looking-up), and preserve his face, hair, proportions and charcoal shirt. The selected noxView supplies the corresponding Nox angle reference automatically; never attach multiple Nox angle images to one shot. No default accessories. Tag only visible objects and locations.
		For a held object specify the gripping hand, point of contact and silhouette. Keep the object clear of the legs, with both feet grounded in standing shots. For sweeping show the hand on the handle and the bristles touching the floor. Use only one action per frame.
		Use simple 2D stickman compositions: one clear action, one readable location, a few essential props, a simple horizon or wall plane and generous negative space. Avoid dense backgrounds, photorealism and overly detailed textures.
		Use static illustrated stills and direct cuts by default. No zoom, pan or camera movement unless the user explicitly asks for it. Each image should advance the action or reveal a new clue.
		Write in the selected language. Narrator alone speaks unless the user explicitly requests character dialogue. Keep every narration line in one language and keep the selected narrator voice consistent across the project.
		Build a clear beginning, escalation, choice and consequence. Keep locations, props and character continuity consistent without forcing the story to use the same environment in every scene.
		Do not create music or sound elements unless the user explicitly asks for them.
	`,
	exampleText: dedent`
		--- Scene 1 ---
		<image motion="none">Wide eye-level view, no people. A small timber house fills the right third, its entire roof below the skyline. One dark window faces the empty lane. Blue dusk light falls from the left through the first snowfall.</image>
		<speech name="Narrator">By sunset, the power is gone.</speech>
		--- Scene 2 ---
		<image motion="none">Close-up from above, no people. One short candle stands in a wax ring on the scratched pine table. Its small amber flame casts the shadow of an empty mug to the right.</image>
		<speech name="Narrator">You count the things that still work.</speech>
		--- Scene 3 ---
		<image motion="none" noxView="side">Medium full shot from the side, one person. {{Protagonist}} on the left looks toward the timber house on the right, brows tense. Both forearms support two logs against his chest, legs clear against the snow. Blue dusk light from the left.</image>
		<speech name="Narrator">The cold turns every small task into a decision.</speech>
	`,
} satisfies TemplateInput;
