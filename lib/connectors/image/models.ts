import type { ModelRef, ModelsByProvider, VisualModelEntry } from "../types";
import { OPENSLOP_IMAGE_MODELS } from "./openslop/models";
import { RUNWARE_IMAGE_MODELS } from "./runware/models";
import { CODEX_IMAGE_MODELS } from "./codex/models";

export const EZMAKER_IMAGE_MODELS = {
	"EzMaker Image-to-Image (UI)": {
		id: "ezmaker-image-to-image-ui",
		cost: "low",
		speed: "medium",
		resolutions: ["1152p"],
		description:
			"Runs EzMaker's visible Image-to-Image page with a reference image and downloads the generated result.",
	},
} as const;

export const VASTAI_IMAGE_MODELS = {
	"FLUX.2 Klein 4B Distilled": {
		id: "black-forest-labs/FLUX.2-klein-4B",
		cost: "low",
		speed: "medium",
		resolutions: ["1152p"],
		description:
			"Pinned Vast.ai RTX 3060 production profile; 16:9 output is normalized to 1024×576 by the cloud workflow.",
	},
} as const;

export const IMAGE_MODELS = {
	openslop: OPENSLOP_IMAGE_MODELS,
	codex: CODEX_IMAGE_MODELS,
	"ezmaker-ui": EZMAKER_IMAGE_MODELS,
	vastai: VASTAI_IMAGE_MODELS,
	runware: RUNWARE_IMAGE_MODELS,
} satisfies ModelsByProvider<VisualModelEntry>;

export const DEFAULT_IMAGE_MODEL: ModelRef = {
	provider: "codex",
	model: "Codex ImageGen",
};
