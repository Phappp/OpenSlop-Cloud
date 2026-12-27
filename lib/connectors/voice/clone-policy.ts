export const voicePolicy = Object.freeze({
	voice_mode: "cloned_only",
	voice_design_enabled: false,
	voice_fallback_enabled: false,
	allow_provider_default_voice: false,
	allow_unregistered_voice: false,
	provider: "omnivoice",
	model: "OmniVoice PyTorch",
} as const);

export const cloneLanguages = {
	"vietnamese-narrator-clone": "vi",
	"foreign-narrator-clone": "en",
} as const;

export function requireClone(
	provider: unknown,
	id: unknown,
	language?: string,
) {
	if (
		provider !== voicePolicy.provider ||
		typeof id !== "string" ||
		!Object.hasOwn(cloneLanguages, id)
	)
		throw new Error(
			"Hãy chọn giọng clone đã đăng ký trong Narrator (OmniVoice PyTorch).",
		);
	const expected = cloneLanguages[id as keyof typeof cloneLanguages];
	if (language && language !== "auto" && language !== expected)
		throw new Error("Giọng clone không khớp ngôn ngữ dự án: " + expected);
	return id;
}

export function requireCloneRequest(request: Record<string, unknown>) {
	const id = requireClone(
		request.provider,
		request.voiceId,
		typeof request.language === "string" ? request.language : undefined,
	);
	if (
		request.model !== voicePolicy.model ||
		[request.voiceCloneProfileId, request.cloneProfileId].some(
			(value) => value !== undefined && value !== id,
		) ||
		request.instruct ||
		request.voiceDesign ||
		request.fallbackVoiceId ||
		(request.voice_mode !== undefined &&
			request.voice_mode !== voicePolicy.voice_mode)
	)
		throw new Error("Cấu hình giọng xung đột với giọng clone đã đăng ký.");
	return id;
}
