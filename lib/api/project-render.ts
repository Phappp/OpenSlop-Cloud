import { createServiceClient } from "@/lib/supabase/service";
import { isScene } from "@/lib/canvas/scenes";
import { deserializeWithScenes } from "@/lib/project/serialize";
import {
	SAVED_PROJECT_COLUMNS,
	parseSavedProject,
} from "@/lib/project/saved-project";
import { EMPTY_SNAPSHOT } from "@/lib/generation/snapshots";
import { buildRenderLayout } from "@/lib/render/scene-builder";
import { resolveElements } from "@/lib/render/resolve";
import type { RenderLayout } from "@/lib/render/types";

/**
 * Loads only the saved document owned by the job's authenticated user and
 * derives the same layout used by the editor's timeline.
 */
export async function loadProjectRenderLayout(
	userId: string,
	projectId: string,
): Promise<RenderLayout> {
	const supabase = createServiceClient();
	const { data, error } = await supabase
		.from("projects")
		.select(SAVED_PROJECT_COLUMNS)
		.eq("id", projectId)
		.eq("user_id", userId)
		.maybeSingle();
	if (error)
		throw new Error(`Failed to load project for render: ${error.message}`);
	if (!data) throw new Error("Project render scope is not owned by this user");

	const saved = parseSavedProject(data);
	const nodes = deserializeWithScenes(
		saved.script,
		saved.store.models,
		(index) => `scene-${index + 1}`,
	);
	for (const [i, scene] of nodes.filter(isScene).entries()) {
		for (const el of scene.children) {
			const review = saved.generation[el.id]?.result?.visualReview;
			if (el.type === "image" && review && review !== "approved")
				throw new Error(
					"Cảnh " +
						(i + 1) +
						(review === "rejected"
							? " có ảnh bị loại."
							: " cần duyệt ảnh trước khi xuất."),
				);
		}
	}
	const speech = nodes
		.filter(isScene)
		.flatMap((s) => s.children)
		.filter((e) => e.type === "speech");
	const visuals = nodes
		.filter(isScene)
		.flatMap((s) => s.children)
		.filter((e) => e.type === "image" || e.type === "video");
	const missingSpeech = speech.filter(
		(e) => !saved.generation[e.id]?.result?.audioUrl,
	);
	const missingVisuals = visuals.filter((e) => {
		const result = saved.generation[e.id]?.result;
		return e.type === "image" ? !result?.imageUrl : !result?.videoUrl;
	});
	if (missingSpeech.length > 0 || missingVisuals.length > 0) {
		const missing = [
			...(missingSpeech.length ? [`voice ${missingSpeech.length} cảnh`] : []),
			...(missingVisuals.length
				? [`hình/video ${missingVisuals.length} cảnh`]
				: []),
		].join(" và ");
		throw new Error(
			`Chưa thể xuất video: còn thiếu ${missing}. Hoàn tất generate rồi thử lại để tránh lệch khung hình với voice.`,
		);
	}
	if (speech.some((e) => saved.generation[e.id]?.result?.audioUrl)) {
		const { projectClone } = await import("./project-voice");
		const id = projectClone(saved.script, saved.store.scriptSettings?.language);
		for (const e of speech) {
			const snapshot = saved.generation[e.id];
			if (
				snapshot?.result?.audioUrl &&
				snapshot.resultInputs?.dependencies[
					(e.generationAttributes?.name || "Narrator") + "'s voice"
				] !== id
			)
				throw new Error(
					"Giọng đã tạo không trùng giọng clone hoặc chưa có bằng chứng giọng cho " +
						e.id,
				);
		}
	}
	const resolved = resolveElements(
		nodes.filter(isScene),
		(elementId) => saved.generation[elementId] ?? EMPTY_SNAPSHOT,
	);
	return buildRenderLayout(resolved, saved.store.videoSettings);
}
