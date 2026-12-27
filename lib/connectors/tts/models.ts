import type { ModelRef, ModelsByProvider } from "../types";
import { CARTESIA_TTS_MODELS } from "./cartesia/models";
import { MOSS_TTS_MODELS } from "./moss/models";
import { OMNIVOICE_TTS_MODELS } from "./omnivoice/models";
import { OPENSLOP_TTS_MODELS } from "./openslop/models";

export const TTS_MODELS = {
	openslop: OPENSLOP_TTS_MODELS,
	cartesia: CARTESIA_TTS_MODELS,
	moss: MOSS_TTS_MODELS,
	omnivoice: OMNIVOICE_TTS_MODELS,
} satisfies ModelsByProvider;

export const DEFAULT_TTS_MODEL: ModelRef = {
	provider: "openslop",
	model: "Sonic 3.6",
};
