import { dedent } from "@/lib/dedent";
import type { TemplateInput } from "../templates";

export const lastSignal = {
	id: "last-signal",
	length: "10-15m",
	name: "Last Signal",
	promptPrefix: "POV survival story set in",
	color: "#116B72",
	style: {
		description:
			"Hand-inked 2D survival comic. Expressive stick figures with ivory oval faces and wiry charcoal limbs against detailed layered scenery. Petrol blue shadows, weathered teal, grainy paper, amber pools of light. Reserve vermilion for the radio. Alternate wide silhouettes with tactile close-ups of objects. No baked-in captions or logos.",
	},
	referenceImages: [
		"/last-signal/1.png",
		"/last-signal/2.png",
		"/last-signal/3.png",
		"/last-signal/4.png",
	],
	characters: {
		Narrator: {
			gender: "masculine",
			age: "adult",
			language: "en",
			pickedVoiceId: "foreign-narrator-clone",
			provider: "omnivoice",
			model: "OmniVoice PyTorch",
			description:
				"Calm, close, understated storyteller. Pause before each hard choice.",
		},
		Protagonist: {
			description: "Silent adult survivor",
			appearance:
				"Adult stick figure, ivory oval face, black dot eyes, angular brows, mustard yellow hooded raincoat with a white reflective stripe, thin black limbs, red pocket radio on a diagonal strap.",
		},
	},
	showcase: {
		image: "/last-signal.svg",
		title: "Last Signal · Survival POV",
		description:
			"One survivor, a fading radio and a choice that changes what happens next.",
		examplePrompt:
			"a lighthouse cut off for 72 hours during a typhoon. A distress call comes from the locked floor below.",
	},
	guide: dedent`
		Use reference 1 for Protagonist's proportions, striped coat, gloves, boots and radio. References 2–4 guide outdoor scale, shelter lighting and close-up expressions. Adapt locations and weather to the story.
		Write in the selected language. Narrator alone speaks, addressing the viewer as you. Use Protagonist for the silent viewer character in visual directions.
		For Last Signal, keep every narration line in one language and use the pinned Narrator voice asset. Do not switch voice, provider or language between scenes. For Vietnamese output, explicitly change the Narrator voice to the Vietnamese clone before generation.
		Open mid-action with a precise time, a sensory detail and an impossible signal. Skip greetings. Adapt the signal to the setting and era. Respect the user's premise over the sample.
		Build five time-marked chapters around isolation, inventory, a costly decision, its delayed consequence and the final transmission. Show two plausible options before committing. Track remaining supplies, wet clothing, damage and geography across shots. Each solution changes the next problem.
		Plant a small visual clue early. Reveal its meaning in the last shot and answer the opening question. Keep fictional events distinct from verified history. Avoid invented safety advice.
		For narrated stories use static illustrations and direct cuts. Each scene contains one <image motion="none"> followed by one short <speech name="Narrator">. No zoom, pan, camera movement or video clips. Cut on a change of action, clue or reaction. Aim for 2–4 seconds per picture (roughly 5–10 English words), about 15–25 pictures per minute. Let a reveal linger. Split long sentences at natural pauses, preserving the flow of narration. Never stack several pictures before one speech.
		Do not create <music> or <sound> elements unless the user explicitly asks for a soundtrack or sound effects. Narration and still images are the default Last Signal mix.
		Alternate wide geography, hands, object details and reactions. Each new picture reveals something. Keep the same face and costume across angles. Never repeat the sample plot unless requested.
	`,
	exampleText: dedent`
		--- Scene 1 ---
		<image motion="none">Wide through rain-streaked lighthouse glass. An empty pier at night.</image>
		<speech name="Narrator">At two seventeen, the last boat leaves.</speech>
		--- Scene 2 ---
		<image motion="none">Close on the amber lamp of the red radio clipped to {{Protagonist}}.</image>
		<speech name="Narrator">Three clicks. Your brother's distress code.</speech>
		--- Scene 3 ---
		<image motion="none">Black glove of {{Protagonist}} on the power switch. The lamp is dark.</image>
		<speech name="Narrator">You switch the radio off.</speech>
		--- Scene 4 ---
		<image motion="none">Amber light under a steel hatch between the wet boots of {{Protagonist}}.</image>
		<speech name="Narrator">The clicks continue under your boots.</speech>
	`,
} satisfies TemplateInput;
