import { z } from "zod";
import type { AssetResult } from "@/lib/connectors/types";
import type { GenerationInputs } from "@/lib/generation/inputs";
import { GenerationSnapshotSchema } from "@/lib/generation/snapshots";
import { selectColumns } from "@/lib/supabase/select-columns";
import { ProjectDataSchema } from "./store";

/** A saved project, whether the project row or one of its versions. */
const SavedProjectSchema = z.object({
	script: z.string(),
	store: ProjectDataSchema,
	generation: GenerationSnapshotSchema,
});

export type SavedProject = z.infer<typeof SavedProjectSchema>;

export const SAVED_PROJECT_COLUMNS = selectColumns(SavedProjectSchema);

export const parseSavedProject = (raw: unknown): SavedProject =>
	SavedProjectSchema.parse(raw);

const LEGACY_TEMPLATE_PREFIX = "http://localhost:3000/last-signal/";

/**
 * Projects created by older local runs can contain two kinds of stale URLs:
 * relative object-store paths and template references tied to port 3000.
 * Resolve those values at the server boundary so the client never requests
 * them from the wrong origin. This is intentionally in-memory only; autosave
 * can persist the corrected URLs later without mutating the project here.
 */
function normalizeStoredUrl(url: string, blobBaseUrl: string): string {
	const parts = url.split(",");
	if (
		parts.length > 1 &&
		parts.some((part) => part.trim().startsWith(LEGACY_TEMPLATE_PREFIX))
	) {
		return parts
			.map((part) => normalizeStoredUrl(part.trim(), blobBaseUrl))
			.join(",");
	}
	if (url.startsWith(LEGACY_TEMPLATE_PREFIX)) {
		return `/last-signal/${url.slice(LEGACY_TEMPLATE_PREFIX.length)}`;
	}
	if (url.startsWith("/assets/") && blobBaseUrl) {
		return `${blobBaseUrl.replace(/\/+$/, "")}${url}`;
	}
	return url;
}

function normalizeStringRecord(
	record: Record<string, string>,
	blobBaseUrl: string,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(record).map(([key, value]) => [
			key,
			normalizeStoredUrl(value, blobBaseUrl),
		]),
	);
}

function normalizeResult(
	result: AssetResult,
	blobBaseUrl: string,
): AssetResult {
	return {
		...result,
		...(result.imageUrl
			? { imageUrl: normalizeStoredUrl(result.imageUrl, blobBaseUrl) }
			: {}),
		...(result.audioUrl
			? { audioUrl: normalizeStoredUrl(result.audioUrl, blobBaseUrl) }
			: {}),
		...(result.videoUrl
			? { videoUrl: normalizeStoredUrl(result.videoUrl, blobBaseUrl) }
			: {}),
	};
}

function normalizeInputs(
	inputs: GenerationInputs,
	blobBaseUrl: string,
): GenerationInputs {
	return {
		...inputs,
		reads: normalizeStringRecord(inputs.reads, blobBaseUrl),
		dependencies: normalizeStringRecord(inputs.dependencies, blobBaseUrl),
	};
}

/** Normalize legacy local asset URLs without writing to the saved project. */
export function normalizeSavedProjectUrls(
	project: SavedProject,
	blobBaseUrl: string,
): SavedProject {
	return {
		...project,
		script: project.script.replaceAll(LEGACY_TEMPLATE_PREFIX, "/last-signal/"),
		store: {
			...project.store,
			media: project.store.media.map((item) => ({
				...item,
				url: normalizeStoredUrl(item.url, blobBaseUrl),
			})),
		},
		generation: Object.fromEntries(
			Object.entries(project.generation).map(([id, snapshot]) => [
				id,
				{
					...snapshot,
					result: snapshot.result
						? normalizeResult(snapshot.result, blobBaseUrl)
						: null,
					resultInputs: snapshot.resultInputs
						? normalizeInputs(snapshot.resultInputs, blobBaseUrl)
						: null,
				},
			]),
		),
	};
}
