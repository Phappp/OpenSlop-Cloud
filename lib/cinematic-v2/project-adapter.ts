import { isScene } from "@/lib/canvas/scenes";
import { isSpeech } from "@/lib/canvas/guards";
import { getPromptText } from "@/lib/generation/inputs";
import {
	EMPTY_SNAPSHOT,
	type ElementSnapshot,
} from "@/lib/generation/snapshots";
import { deserializeWithScenes } from "@/lib/project/serialize";
import type { ProjectData } from "@/lib/project/store";
import { resolveElements } from "@/lib/render/resolve";
import {
	AlignmentSchema,
	StoryPackageSchema,
	type Alignment,
	type StoryPackage,
} from "./contracts";
import type { VisualCandidate } from "./timeline-planner";

export type LegacyProjectAdapterInput = {
	projectId: string;
	revision: number;
	locale: string;
	script: string;
	store: ProjectData;
	generation: Record<string, ElementSnapshot>;
	/** Rights must be explicitly approved; generated/uploaded is not proof of rights. */
	approvedAssetIds?: ReadonlySet<string>;
	/** A canonical, already-concatenated voice track and its real alignment. */
	voice?: { voiceAssetId: string; alignment: Alignment };
};

export type LegacyProjectAdapterResult = {
	story: StoryPackage;
	assets: VisualCandidate[];
	voice?: LegacyProjectAdapterInput["voice"];
	warnings: string[];
};

const visualShotTypes = ["establishing", "wide", "medium", "reaction"] as const;

/**
 * Converts the current OSML + generation snapshot format into the additive V2
 * planning inputs. It never edits the source document and never promotes an
 * asset to approved without an explicit rights decision.
 */
export function adaptLegacyProjectToV2(
	input: LegacyProjectAdapterInput,
): LegacyProjectAdapterResult {
	const warnings: string[] = [];
	const nodes = deserializeWithScenes(
		input.script,
		input.store.models,
		(index) => `v2-scene-${index + 1}`,
	);
	const scenes = nodes.filter(isScene);
	if (scenes.length === 0)
		throw new Error("Cannot adapt a legacy project without at least one scene");

	const resolved = resolveElements(
		scenes,
		(elementId) => input.generation[elementId] ?? EMPTY_SNAPSHOT,
	);
	const resolvedByScene = new Map(
		scenes.map((scene) => [
			scene.id,
			resolved.filter((element) => element.sceneId === scene.id),
		]),
	);
	const approved = input.approvedAssetIds ?? new Set<string>();
	const assets: VisualCandidate[] = [];

	const beats = scenes.map((scene, index) => {
		const sceneElements = resolvedByScene.get(scene.id) ?? [];
		const narration = scene.children
			.filter(isSpeech)
			.map(getPromptText)
			.filter(Boolean)
			.join(" ");
		const visuals = sceneElements.filter(
			(element) => element.type === "image" || element.type === "video",
		);
		const visualIntent = visuals.map((element) => element.prompt).find(Boolean);
		if (!narration)
			warnings.push(
				`Scene ${index + 1} has no speech text; the beat is marked as no narration`,
			);
		if (!visualIntent)
			warnings.push(`Scene ${index + 1} has no resolved visual prompt`);

		for (const [visualIndex, element] of visuals.entries()) {
			assets.push({
				assetId: element.id,
				beatId: `beat-${String(index + 1).padStart(2, "0")}`,
				shotType: visualShotTypes[visualIndex % visualShotTypes.length],
				visualIntent: element.prompt || `Legacy scene ${index + 1} visual`,
				preferredMotionTier: element.type === "video" ? "A1" : "A0",
				rightsApproved: approved.has(element.id),
			});
		}

		return {
			beat_id: `beat-${String(index + 1).padStart(2, "0")}`,
			order: index + 1,
			narration: narration || "No narration in legacy scene",
			visual_intent: visualIntent || `Legacy scene ${index + 1} visual`,
			emotion: "unspecified",
			intensity: 0.5,
			function:
				index === 0
					? "hook"
					: index === scenes.length - 1
						? "resolution"
						: "setup",
			character_ids: [],
			prop_ids: [],
			importance: 0.5,
			facts_lock: [],
		};
	});

	if (assets.length === 0)
		warnings.push(
			"No resolved image/video assets were found in the legacy project",
		);
	if (assets.some((asset) => !asset.rightsApproved))
		warnings.push("One or more visual assets require explicit rights approval");
	if (!input.voice)
		warnings.push(
			"No canonical V2 voice track was supplied; OmniVoice without timestamps is not converted to alignment",
		);

	return {
		story: StoryPackageSchema.parse({
			schema_version: "story.v2",
			story_id: `story-${input.projectId}`,
			source_locale: input.locale,
			target_locale: input.locale,
			title: input.store.title || "Untitled story",
			facts_lock: [],
			beats,
		}),
		assets,
		voice: input.voice
			? {
					voiceAssetId: input.voice.voiceAssetId,
					alignment: AlignmentSchema.parse(input.voice.alignment),
				}
			: undefined,
		warnings,
	};
}
