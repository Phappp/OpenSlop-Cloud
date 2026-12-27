import { getCanvasElements, voiceOf } from "@/lib/canvas/assets";
import { deserializeWithScenes } from "@/lib/project/serialize";
import {
	requireClone,
	requireCloneRequest,
	voicePolicy,
} from "@/lib/connectors/voice/clone-policy";
import { createServiceClient } from "@/lib/supabase/service";
import { voiceCloneProfileAvailable } from "@/lib/cinematic-v2/voice-clone-profile";
import type { JobRow } from "./jobs";

export function projectClone(script: string, language?: string) {
	const canvas = getCanvasElements(deserializeWithScenes(script));
	const speakers = new Set(
		canvas
			.filter((e) => e.type === "speech")
			.map((e) => e.generationAttributes?.name || "Narrator"),
	);
	if (!speakers.size) speakers.add("Narrator");
	const ids = new Set(
		Array.from(speakers, (name) => {
			const v = voiceOf(canvas, name);
			if (v.model && v.model !== voicePolicy.model)
				throw new Error("Chọn OmniVoice PyTorch cho " + name);
			const id = requireClone(v.provider, v.pickedVoiceId, v.language);
			return requireClone(v.provider, id, language);
		}),
	);
	if (ids.size !== 1)
		throw new Error("Tất cả lời thoại phải dùng cùng một giọng clone.");
	return [...ids][0];
}

export async function validateSpeechJob(job: JobRow) {
	const id = requireCloneRequest(job.request);
	if (!job.project_id || !voiceCloneProfileAvailable(id))
		throw new Error("Thiếu dự án, model hoặc hồ sơ giọng clone.");
	const { data, error } = await createServiceClient()
		.from("projects")
		.select("script,store")
		.eq("id", job.project_id)
		.eq("user_id", job.user_id)
		.single();
	if (
		error ||
		!data ||
		projectClone(data.script, data.store?.scriptSettings?.language) !== id
	)
		throw new Error(
			"Giọng không khớp dự án đã lưu. Kiểm tra Narrator và đợi lưu trước khi tạo lại.",
		);
}
