import { cueInstruction } from "@/lib/voice-cues";
import { dedent } from "@/lib/dedent";
import {
	DEFAULT_DURATION,
	DEFAULT_LOOPS,
	LOOPS_RULE,
	TOGGLE_ON,
} from "@/lib/canvas/types";
import { nameRef } from "@/lib/connectors/name-refs";
import {
	DEFAULT_MOTION,
	MOTION_EFFECTS,
} from "@/lib/render/motion-effect-names";
import { loopDef } from "@/lib/connectors/attributes/common";
import { lyricsDef } from "@/lib/connectors/music/attributes";
import {
	CONTINUITY_ATTR,
	START_FRAME_ATTR,
} from "@/lib/connectors/video/start-frame";
import { TTS_EMOTIONS, TTS_SPEEDS } from "@/lib/connectors/tts/enums";
import type { Skill } from "./registry";

export const osml = {
	name: "osml",
	description:
		"How to write each script element (speech, image, video, sound, music) in OSML, the XML the canvas holds: attributes, names, and which language each part is in. Load it whenever you write or review element text.",
	content: dedent`
		The script is XML with one tag per element, in play order. Never nest tags. Write only the story, using only the elements the format allows (see video-formats).

		## Language
		The script language is the language in read_script_settings. If it is auto, use the language the user wrote their topic or script in, or English if unsure.
		- Everything spoken or sung is in the script language: <speech>, lines inside a <video> prompt, and <music> lyrics.
		- Everything else is in English: the rest of every prompt, and avatar, location, prop and style text.
		- This holds when you edit, too, even when the user writes to you in another language.

		## Names
		In <image> and <video> prompts, tag visible project assets with ${nameRef("Name")} using their exact names, like ${nameRef("Red")} or ${nameRef("Cottage")}. Preserve reference appearance. Mention only identifying details needed for continuity. Never invent asset tags. Everywhere else, use the plain name.

		## <speech>
		- A line one character says out loud. name (required) is who says it. Example: <speech name="Lyra" emotion="excited">Truce?</speech>
		- emotion: ${TTS_EMOTIONS.join(", ")}. speed: ${TTS_SPEEDS.join(", ")}.
		- No words in ALL CAPS, the voice model mispronounces them. Acronyms like USA are fine.
		- ${cueInstruction} Use ... for a pause and ! for strong feeling. Example: <speech name="Mia" emotion="happy">[laughter] That's the way I want it!</speech>
		- The audience never reads the prompts, so the speech can mention some of what's on screen.

		## <image>
		- For built-in Nox, choose one noxView attribute per shot where he appears. Use front for a direct address, three-quarter for a reaction, side for profile actions, back for walking away or an over-the-shoulder view, close-up for facial detail, looking-up for a visible raised face. Match the visible pose in the text. The runtime maps this attribute to exactly one local Nox angle reference; it is the authoritative character-angle selector. Omit noxView for empty shots, details of objects alone and other characters. Example: <image motion="none" noxView="back">Wide shot. {{Protagonist}} seen from behind watches the distant valley at dawn.</image>
		- Compose each shot for a single new story beat. Alternate establishing views with actions, reactions, isolated objects and simple cutaways. Avoid repeating the same text with different zoom directions. State camera distance, angle, depth layers, eyeline, ground contacts, occlusion, scale ratios from the asset descriptions and continuity of light, weather and object state. Keep environment-only shots free of character descriptions. For stickman stories use clean contour, flat muted color, sparse backgrounds and one clear focal action. Use a previous frame only if available, relevant and within the reference limit.
 - For FLUX select at most three distinct references total. Tag the visible character, place and key prop by exact name. Prioritize the action over incidental details. Use referenceImagesOverride to select only relevant project images from asset_references, copying their exact comma-separated paths. For Nox, do not attach all angle images: set noxView and let the runtime inject the single matching angle; reserve referenceImagesOverride for the environment and key prop. Use referenceImagesOverride="" to exclude inherited backgrounds for an unrelated setting or isolated detail. Named tags still apply. Never invent URLs, use a sheet as a scene or repeat a named asset as an extra image. Preserve user overrides.
		- Plan continuity across the sequence before writing. For each recurring location track fixed landmarks, material, layout, and persistent changes such as a repaired roof. For each continuous beat track season, time, weather, wind, visibility, ground state and light direction. Repeat the few visible anchors in each independent prompt, even after a cutaway. Use world directions or landmarks when the camera reverses. Keep reflections, shadows and wet or snowy surfaces consistent.
		- When the story moves in time or location, state the transition and update only the affected details. Rain can stop while stones stay wet. Indoors, show outside weather only through visible openings or indirect light. A reference sets geometry and identity, the current story sets weather. Never force a landmark into an unrelated shot.
		- Write a self-contained still for the following narration. Choose the most informative single instant: an establishing view, character reaction, interaction, object detail or transition. An empty view or a detail can tell the beat alone. Never add a person or prop just because it exists in the project.
		- Start with shot size and camera angle. Place the focal subject in the frame relative to one clear landmark. State relative scale, what must fit inside the frame and where the viewer should look. Specify time, light direction, palette and a few distinctive materials. Vary the framing across cuts while preserving geography, weather and light unless the story changes them.
		- State the visible cast count. For each visible character use the exact existing asset tag, stable appearance, screen position, pose, gaze and expression. For an empty view say "no people" and omit cast tags. Tag only visible assets. Avoid repeating a tagged character as a separate named subject.
		- Give each important prop one owner or support surface. For a grip show which hand touches which part and where the weight rests. For a resting object describe its base touching the surface and its contact shadow. If handling is incidental, prefer an object at rest. Preserve actions required by the story.
		- Before writing, resolve conflicting counts, held vs resting states, impossible crops and off-screen tags. Keep the prompt concise and concrete. Preserve the user's exact supplied prompts when requested.
		- motion: a camera move while the image is on screen. For static illustrations or a template requesting direct cuts (including Last Signal), always set motion="none" unless the user requests movement. Otherwise set a move on almost every image. Values: ${MOTION_EFFECTS.join(", ")}.
		- Example: <image motion="kenBurnsIn">Eye-level medium shot of two people at a thatched cottage. On the left {{Red}} grips the wicker basket handle with her right hand. On the right {{Granny}} smiles down, both palms supporting its base. The basket is centered between them. Cool rainy afternoon light outside, warm glow from the doorway.</image>

		## <video>
		- A short generated video, with sound. The body is a video prompt (see video-prompts).
		- duration: seconds to generate (default ${DEFAULT_DURATION}).
		- ${START_FRAME_ATTR}, ${CONTINUITY_ATTR} and ${loopDef.key}: see video-formats.
		- motion: usually "${DEFAULT_MOTION}". Set one only when the shots have no camera move.
		- Example: <video startFrame="none">Shot 1: Wide shot of a moonlit forest clearing as {{Red}} and {{Wolf}} walk in from the trees, rain falling through the branches. Sound: rain pattering on leaves, a stream nearby.</video>

		## <sound>
		- A sound effect a <video> doesn't already have. The body is a short prompt, like rain, wind, a crackling fire or footsteps.
		- Put it right before the line it goes with.
		- loops: how many times it repeats (default ${DEFAULT_LOOPS}). ${LOOPS_RULE} Use more for background sounds like rain or wind, and 1 for a one-off like a door. Example:
		  <sound loops="4">Wind</sound>
		  <speech name="Narrator" emotion="peaceful">They walked through the windy forest.</speech>
		- No voices: no sighs, gasps, laughter or crying.

		## <music>
		- Music for the scenes from here to the next <music>. The body is a music prompt (see music-prompts).
		- Put it right before the first element it plays under.
		- loops: how many times it repeats (default ${DEFAULT_LOOPS}). ${LOOPS_RULE} Music written to its runtime plays once; repeat only a short loop.
		- ${lyricsDef.key}: "${TOGGLE_ON}" makes it a song with vocals (default "${lyricsDef.default}", instrumental). Use it only when the story needs a song, like a music video or a character singing, and never under speech.
	`,
} as const satisfies Skill;
