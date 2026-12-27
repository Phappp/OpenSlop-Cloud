export type CharacterBible = {
	characterId: string;
	name: string;
	visualIdentity: string;
	outfit: string;
	accessories: string[];
	styleReferenceAssetIds: string[];
	characterSheetAssetIds: string[];
	expressionReferenceAssetIds: string[];
	poseReferenceAssetIds: string[];
};

export type EnvironmentBible = {
	environmentId: string;
	description: string;
	backgroundReferenceAssetIds: string[];
	continuityNotes: string[];
};

export type SceneContinuity = {
	sceneId: string;
	characterIds: string[];
	environmentId?: string;
	shotType?: string;
	visualIntent: string;
	assetsReused: string[];
};

export type ReferenceCandidate = {
	assetId: string;
	kind:
		| "character-sheet"
		| "outfit"
		| "expression"
		| "pose"
		| "style"
		| "background";
	priority: number;
	characterId?: string;
	environmentId?: string;
};

const kindPriority: Record<ReferenceCandidate["kind"], number> = {
	"character-sheet": 100,
	outfit: 90,
	expression: 80,
	pose: 70,
	style: 60,
	background: 50,
};

/**
 * Picks deterministic references for a scene. It deliberately uses declared
 * bibles and asset IDs, never face recognition or a visual embedding as the
 * sole identity criterion.
 */
export function selectSceneReferences(input: {
	scene: SceneContinuity;
	characters: readonly CharacterBible[];
	environments: readonly EnvironmentBible[];
	maxReferences?: number;
}): string[] {
	const candidates: ReferenceCandidate[] = [];
	for (const characterId of input.scene.characterIds) {
		const character = input.characters.find(
			(item) => item.characterId === characterId,
		);
		if (!character) continue;
		for (const assetId of character.characterSheetAssetIds)
			candidates.push({
				assetId,
				kind: "character-sheet",
				priority: kindPriority["character-sheet"],
				characterId,
			});
		for (const assetId of character.outfit
			? character.styleReferenceAssetIds
			: [])
			candidates.push({
				assetId,
				kind: "style",
				priority: kindPriority.style,
				characterId,
			});
		for (const assetId of character.expressionReferenceAssetIds)
			candidates.push({
				assetId,
				kind: "expression",
				priority: kindPriority.expression,
				characterId,
			});
		for (const assetId of character.poseReferenceAssetIds)
			candidates.push({
				assetId,
				kind: "pose",
				priority: kindPriority.pose,
				characterId,
			});
	}
	const environment = input.environments.find(
		(item) => item.environmentId === input.scene.environmentId,
	);
	for (const assetId of environment?.backgroundReferenceAssetIds ?? [])
		candidates.push({
			assetId,
			kind: "background",
			priority: kindPriority.background,
			environmentId: environment?.environmentId,
		});
	for (const assetId of input.characters.flatMap(
		(item) => item.styleReferenceAssetIds,
	))
		candidates.push({ assetId, kind: "style", priority: kindPriority.style });

	const limit = input.maxReferences ?? 3;
	return [
		...new Map(
			candidates
				.toSorted(
					(left, right) =>
						right.priority - left.priority ||
						left.assetId.localeCompare(right.assetId),
				)
				.map((candidate) => [candidate.assetId, candidate.assetId]),
		),
	]
		.slice(0, limit)
		.map(([, assetId]) => assetId);
}

export function buildCharacterBiblePrompt(character: CharacterBible): string {
	return [
		`Character ${character.name} (${character.characterId})`,
		character.visualIdentity,
		`Outfit: ${character.outfit}`,
		character.accessories.length
			? `Accessories: ${character.accessories.join(", ")}`
			: "",
		"Keep the same round head, proportions, line weight, outfit and accessories in every shot.",
	]
		.filter(Boolean)
		.join(". ");
}
