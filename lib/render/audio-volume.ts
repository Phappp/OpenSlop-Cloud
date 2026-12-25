import { interpolate } from "remotion";
import { fadeRamp } from "./fade-ramp";

/**
 * Resolves an audio element's volume to either a constant scalar or a
 * per-frame function that bakes in a fade envelope. Returning a scalar when
 * possible lets Remotion skip per-frame evaluation.
 */
export function audioVolume(
	multiplier: number,
	durationInFrames: number,
	fadeFrames: number,
): number | ((frame: number) => number) {
	const ramp = fadeRamp(durationInFrames, fadeFrames);
	if (!ramp) return multiplier;
	return (frame: number) =>
		interpolate(frame, ramp.input, ramp.output, {
			extrapolateLeft: "clamp",
			extrapolateRight: "clamp",
		}) * multiplier;
}

/** Fade narration only at the tail so the first consonant stays intact. */
export function audioVolumeFadeOut(
	multiplier: number,
	durationInFrames: number,
	fadeFrames: number,
): number | ((frame: number) => number) {
	if (durationInFrames <= 1 || fadeFrames <= 0) return multiplier;
	const edge = Math.min(Math.max(Math.floor(fadeFrames), 1), durationInFrames);
	const fadeStart = durationInFrames - edge;
	if (fadeStart <= 0) {
		return (frame: number) =>
			interpolate(frame, [0, durationInFrames], [1, 0], {
				extrapolateLeft: "clamp",
				extrapolateRight: "clamp",
			}) * multiplier;
	}
	return (frame: number) =>
		interpolate(frame, [0, fadeStart, durationInFrames], [1, 1, 0], {
			extrapolateLeft: "clamp",
			extrapolateRight: "clamp",
		}) * multiplier;
}
