import type { ModelRef, ModelsByProvider, VisualModelEntry } from "../types";
import { OPENSLOP_IMAGE_MODELS } from "./openslop/models";
import { RUNWARE_IMAGE_MODELS } from "./runware/models";
import { CODEX_IMAGE_MODELS } from "./codex/models";

export const IMAGE_MODELS = {
	openslop: OPENSLOP_IMAGE_MODELS,
	codex: CODEX_IMAGE_MODELS,
	runware: RUNWARE_IMAGE_MODELS,
} satisfies ModelsByProvider<VisualModelEntry>;

export const DEFAULT_IMAGE_MODEL: ModelRef = {
	provider: "openslop",
	model: "Seedream 5 Lite",
};
