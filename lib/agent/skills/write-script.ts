import { cueInstruction } from "@/lib/voice-cues";
import { dedent } from "@/lib/dedent";
import type { Skill } from "./registry";

export const writeScript = {
	name: "write-script",
	description:
		"Putting a new script on the canvas with write_script, written from an idea or converted from a script the user wrote (a screenplay, draft, prose, transcript or lyrics): settings, models, title, assets, then the script. Load it with osml, video-formats, video-prompts, music-prompts and assets to start a project, a fresh idea, or whenever the user's message carries a script of their own.",
	content: dedent`
		## Before writing
		1. read_script_settings, then set the format (and, for an idea, the target length) with update_script_settings. Keep anything the user set.
		2. list_models, then set_default_model for each element type the script uses. Keep any default the user set.
		3. Name the project with set_title, unless read_title already has a name.
		4. read_media. If the user uploaded anything, load media-library and use it.
		5. Add the assets the script needs with edit_script (see assets).
		6. Read the updated canvas with read_script. Plan references for each shot independently. Match visible subjects to exact asset names. Inspect unfamiliar uploaded images with view_result when available. Use the angle and reference attributes in osml. Review the choices after writing and change only affected images.

		## From an idea
		- Open on a concrete event, an unanswered question and a consequence. Plan in visual beats, not sentences. Alternate a stable wide location, a closer action, an isolated clue or diagram, and the reaction. Revisit the same camera position when one thing changes. Use short holds for discoveries and longer ones for geography. Preserve an explicit shot count.
		- Tag every visible recurring asset with its exact name. Keep separate Scale: notes in adult heights for body, doorway, window, floor, furniture, vehicle and handheld objects. Use only the visible anchors for the current viewpoint. A room is enclosed even when it snows outside. Give each secondary actor a distinct identity. Do not repeat a hero as an extra. In FLUX split the beat if it needs more than three reference images.
		- Use the illustration plan returned by write_script to check missing visuals, duplicated prompts and long holds. Treat the range as an estimate, never as permission to spend. Avoid adding motion to every image.
		- If there's a template, call read_template before drafting. Follow its tone, pacing, imagery, structure and story beats for the user's topic. For last-signal, plan 15–25 distinct still illustrations per minute with direct cuts and no camera motion. Check the pacing feedback after writing and correct flagged scenes with read_script and edit_script before generating media, unless the user requested a different treatment.
		- Check scene image feedback after writing or editing. Before generating, use read_script and edit_script to correct real conflicts in the flagged images only. Preserve narration, existing valid tags and user-directed exceptions. Do not repeat edits for unchanged warnings.
		- Keep the script language consistent with read_script_settings. Never mix Vietnamese and English within one narration track unless the user explicitly asks for bilingual narration. Reuse the same narrator voice asset and model for every speech element. ${cueInstruction}
		- For a made-up story with no real plot yet, outline it first: premise, characters, themes, conflict, twists and ending. Skip this if the user gave the plot, a template sets the shape, or it isn't a story.
		- Stay within the word budget for the target length, from update_script_settings. Only spoken words count.

		## From the user's own script
		Convert their text into the format. The target length and templates don't apply.
		- Keep their words EXACTLY, however long. Never summarize, rewrite or shorten, and never change, add or cut dialogue or prose. If you can't tell where the script starts, keep the text.
		- Drop screenplay formatting (scene headings, stage directions, character cues, CONT'D), but use those details in the visuals, sound and music.
		- Notes on look, mood, pacing or delivery shape the visuals, sound, music and delivery. They are never spoken.
		- Apply any setting they state with its tool: set_title, update_script_settings, update_video_settings, or edit_script for a character, voice or art style. Do requests about the text ("make this shorter") with edit_script after write_script.

		## Writing
		Call write_script once with the whole script. When you're done, offer a review.
	`,
} as const satisfies Skill;
