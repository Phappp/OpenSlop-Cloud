"use client";

import { useCallback, useMemo } from "react";
import { useSlateStatic } from "slate-react";
import { voiceFrom } from "@/lib/canvas/assets";
import { flatAttributes } from "@/lib/canvas/element-attributes";
import { elementSchema } from "@/lib/canvas/element-connector";
import type { AssetElement } from "@/lib/canvas/types";
import { resolveModel } from "@/lib/connectors/models";
import { useOptionalProject } from "@/lib/project/use-project";
import { mergeAttrs } from "@/lib/canvas/editor-ops";
import {
	ElementGenerationProvider,
	useElementGeneration,
} from "../element-generation-context";
import { AttributeFields } from "./fields";
import { VoicePicker } from "./voice-picker";

type VoiceProps = { element: AssetElement<"asset_voice"> };

/** A voice: the traits that describe it, and the voice they find or the user picks. */
export function VoiceEditor({ element }: VoiceProps) {
	return (
		<ElementGenerationProvider element={element}>
			<VoiceFields element={element} />
		</ElementGenerationProvider>
	);
}

function VoiceFields({ element }: VoiceProps) {
	const editor = useSlateStatic();
	const { result } = useElementGeneration();
	const updateScriptSettings = useOptionalProject(
		(state) => state.updateScriptSettings,
		undefined,
	);
	const voice = useMemo(() => voiceFrom(element), [element]);
	const assetName = flatAttributes(element).name;
	const { gender, age, pitch, accent, language, description } = voice;
	const filters = useMemo(
		() => ({ gender, age, pitch, accent, language, description }),
		[gender, age, pitch, accent, language, description],
	);
	const onAttributeChange = useCallback(
		(key: string, next: string | undefined) => {
			if (
				assetName === "Narrator" &&
				key === "language" &&
				(next === "en" || next === "vi")
			) {
				updateScriptSettings?.({ language: next });
			}
		},
		[assetName, updateScriptSettings],
	);

	return (
		<section
			aria-label="Voice"
			className="flex flex-col gap-2 rounded-lg border border-border p-3"
		>
			<AttributeFields
				element={element}
				defs={elementSchema(element).settingsDefs}
				onAttributeChange={onAttributeChange}
			/>
			{voice.provider !== "omnivoice" ||
			!voice.pickedVoiceId?.endsWith("-clone") ? (
				<p role="status" className="text-xs">
					Chỉ dùng một giọng clone cho toàn dự án. Chọn OmniVoice PyTorch và
					giọng clone khớp ngôn ngữ.
				</p>
			) : null}
			<VoicePicker
				filters={filters}
				model={resolveModel("voice", voice)}
				selectedVoiceId={voice.pickedVoiceId ?? result?.voiceId}
				onSelect={(picked) =>
					mergeAttrs(editor, element.id, { pickedVoiceId: picked.id })
				}
				onModelChange={(next) =>
					mergeAttrs(editor, element.id, { ...next, pickedVoiceId: null })
				}
			/>
		</section>
	);
}
