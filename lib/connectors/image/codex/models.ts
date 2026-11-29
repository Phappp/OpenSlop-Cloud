export const CODEX_IMAGE_MODELS = {
	"Codex ImageGen": {
		id: "codex-imagegen",
		cost: "low",
		speed: "medium",
		resolutions: ["1152p"],
		description:
			"One image through the authenticated local Codex CLI image-generation tool.",
	},
} as const;
