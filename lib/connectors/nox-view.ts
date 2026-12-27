import { z } from "zod";

export const noxViews = z.enum([
	"front",
	"three-quarter",
	"side",
	"back",
	"close-up",
	"looking-up",
]);

export const noxAvatar =
	"/reference-library/watchtower-365-days/nox-single.png";
export const noxFolder = "/reference-library/nox/";

/** The canonical local image for a writer-selected Nox angle. */
export const noxReferenceForView = (view: z.infer<typeof noxViews>): string =>
	`${noxFolder}${view}.png`;

export function noxView(prompt: string) {
	if (
		/\b(rear view|back view|(?:seen|viewed|shot|filmed) from behind|facing away|back to (?:the )?camera|over[ -]the[ -]shoulder)\b|nhìn từ sau|quay lưng/i.test(
			prompt,
		)
	)
		return "back";
	if (
		/\b(looks?|looking|gazing|gazes?|eyes|head tilted)\s+(?:straight )?up(?:wards?)?\b|\bchin raised\b|ngước|ngẩng/i.test(
			prompt,
		)
	)
		return "looking-up";
	if (/\b(three[ -]quarter(?:s)?|3\/4|45 degrees)\b|nghiêng 45/i.test(prompt))
		return "three-quarter";
	if (
		/\b(side view|side[ -]profile|in profile|from the side|profile view|walking sideways)\b|nghiêng 90|nhìn ngang/i.test(
			prompt,
		)
	)
		return "side";
	if (
		/\b(close[ -]?up|headshot|portrait|facial detail)\b|cận mặt/i.test(prompt)
	)
		return "close-up";
	if (
		/\b(front view|facing (?:the )?camera|frontal|looking at (?:the )?camera)\b/i.test(
			prompt,
		)
	)
		return "front";
	if (
		/\b(walking away|walks away|looking (?:out |at ).{0,32}(?:valley|horizon|sunrise)|staring at .{0,24}horizon)\b/i.test(
			prompt,
		)
	)
		return "back";
	if (
		/\b(sweeps?|sweeping|crouches|crouching|marks? a .*scratch)\b/i.test(prompt)
	)
		return "side";
	if (/\b(sits|sitting|planting|smiling)\b/i.test(prompt))
		return "three-quarter";
	return "front";
}

/** Only substitute the built-in avatar. Preserve user artwork and voice assets. */
export function noxAvatarForShot(
	url: string,
	prompt: string,
	selected?: string,
) {
	if (url === noxFolder + "winter/front.png") {
		const angle = noxViews.safeParse(selected).data ?? noxView(prompt);
		return noxFolder + "winter/" + angle + ".png";
	}
	if (url !== noxAvatar) return url;
	return noxReferenceForView(
		noxViews.safeParse(selected).data ?? noxView(prompt),
	);
}
