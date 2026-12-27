import type { Voice } from "@/lib/project/types";

// Never change the selected identity when editing the script language.
export function narratorLanguageSync(
	language: string | undefined,
	voice: Pick<Voice, "provider" | "language" | "pickedVoiceId"> | undefined,
) {
	if (
		!voice ||
		voice.provider !== "omnivoice" ||
		(language !== "en" && language !== "vi") ||
		voice.language === language ||
		voice.pickedVoiceId
	)
		return null;
	return { language };
}
