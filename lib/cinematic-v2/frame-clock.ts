import type { z } from "zod";
import type { V2FpsSchema } from "./contracts";

export type RationalFps = z.infer<typeof V2FpsSchema>;

export class FrameClock {
	readonly fps: RationalFps;

	constructor(fps: RationalFps = { num: 24, den: 1 }) {
		if (
			!Number.isInteger(fps.num) ||
			!Number.isInteger(fps.den) ||
			fps.num <= 0 ||
			fps.den <= 0
		)
			throw new Error("FPS must be a positive rational number");
		this.fps = fps;
	}

	get framesPerSecond(): number {
		return this.fps.num / this.fps.den;
	}

	secondsToFrames(
		seconds: number,
		mode: "floor" | "round" | "ceil" = "round",
	): number {
		if (!Number.isFinite(seconds) || seconds < 0)
			throw new Error("Seconds must be finite and non-negative");
		const raw = seconds * this.framesPerSecond;
		return mode === "floor"
			? Math.floor(raw)
			: mode === "ceil"
				? Math.ceil(raw)
				: Math.round(raw);
	}

	framesToSeconds(frames: number): number {
		if (!Number.isInteger(frames) || frames < 0)
			throw new Error("Frames must be a non-negative integer");
		return frames / this.framesPerSecond;
	}

	secondsToMilliseconds(seconds: number): number {
		return Math.round(seconds * 1000);
	}

	msToFrames(
		milliseconds: number,
		mode: "floor" | "round" | "ceil" = "round",
	): number {
		return this.secondsToFrames(milliseconds / 1000, mode);
	}

	ceilDurationFrames(
		durationSeconds: number,
		intentionalTailSeconds = 0,
	): number {
		return this.secondsToFrames(
			durationSeconds + intentionalTailSeconds,
			"ceil",
		);
	}
}
