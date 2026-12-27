import type { ModelRef, ModelsByProvider } from "../types";
import { ANTHROPIC_LLM_MODELS } from "./anthropic/models";
import { OPENSLOP_LLM_MODELS } from "./openslop/models";

export const LLM_MODELS = {
	openslop: OPENSLOP_LLM_MODELS,
	"claude-local": {
		"Claude Code Local · Sonnet": {
			id: "sonnet",
			cost: "medium",
			speed: "medium",
		},
		"Claude Code Local · Opus": { id: "opus", cost: "high", speed: "low" },
		"Claude Code Local · Haiku": { id: "haiku", cost: "low", speed: "high" },
	},
	anthropic: ANTHROPIC_LLM_MODELS,
} satisfies ModelsByProvider;

export const DEFAULT_LLM_MODEL: ModelRef = {
	provider: "openslop",
	model: "Claude Opus 5.5",
};
