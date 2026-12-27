"use client";

import { useEffect } from "react";
import { useSlateSelector, useSlateStatic } from "slate-react";
import { findAsset, voiceFrom } from "@/lib/canvas/assets";
import { mergeAttrs } from "@/lib/canvas/editor-ops";
import { narratorLanguageSync } from "@/lib/canvas/narrator-language";
import type { CanvasEditor } from "@/lib/canvas/types";
import { useProject } from "@/lib/project/use-project";

function narratorFingerprint(editor: CanvasEditor): string {
	const asset = findAsset(editor.children, "asset_voice", "Narrator");
	if (!asset) return "";
	const voice = voiceFrom(asset);
	return [voice.provider, voice.language, voice.pickedVoiceId].join("|");
}

/** Keeps the built-in Narrator preview and generated speech on the selected language. */
export function NarratorLanguageSync() {
	const editor = useSlateStatic();
	const projectLanguage = useProject((state) => state.scriptSettings.language);
	const fingerprint = useSlateSelector(narratorFingerprint);

	useEffect(() => {
		const narrator = findAsset(editor.children, "asset_voice", "Narrator");
		if (!narrator) return;

		const next = narratorLanguageSync(projectLanguage, voiceFrom(narrator));
		if (!next) return;

		mergeAttrs(editor, narrator.id, next);
	}, [editor, fingerprint, projectLanguage]);

	return null;
}
