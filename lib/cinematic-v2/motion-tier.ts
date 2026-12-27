import type { TimelineShot } from "./contracts";

export type MotionTier = TimelineShot["motion"]["tier"];
export type MotionProfile =
	| "cpu-lite"
	| "balanced"
	| "cinematic-high"
	| "preview";

const RANK: Record<MotionTier, number> = {
	A0: 0,
	A1: 1,
	A2: 2,
	A3: 3,
	A4: 4,
};

const PROFILE_MAX: Record<MotionProfile, MotionTier> = {
	preview: "A0",
	"cpu-lite": "A1",
	balanced: "A2",
	"cinematic-high": "A3",
};

export type MotionSelection = {
	requested: MotionTier;
	selected: MotionTier;
	warnings: string[];
	reviewRequired: boolean;
};

export function chooseSupportedMotionTier(input: {
	requested: MotionTier;
	profile: MotionProfile;
	i2vEnabled?: boolean;
	importance?: number;
	motionNeed?: number;
	usedI2vShots?: number;
	usedI2vSeconds?: number;
	maxI2vShots?: number;
	maxI2vSeconds?: number;
}): MotionSelection {
	const maxTier = PROFILE_MAX[input.profile];
	const warnings: string[] = [];
	let selected = input.requested;
	let reviewRequired = false;

	const budgetAllowsA4 =
		input.profile === "cinematic-high" &&
		input.i2vEnabled === true &&
		(input.maxI2vShots ?? 0) > (input.usedI2vShots ?? 0) &&
		(input.maxI2vSeconds ?? 0) > (input.usedI2vSeconds ?? 0) &&
		(input.importance ?? 0) >= 0.75 &&
		(input.motionNeed ?? 0) >= 0.75;
	if (selected === "A4" && budgetAllowsA4)
		return { requested: input.requested, selected, warnings, reviewRequired };

	if (RANK[selected] > RANK[maxTier]) {
		selected = maxTier;
		if (input.requested === "A4") reviewRequired = true;
		warnings.push(
			`${input.requested} is unavailable in ${input.profile}; fell back to ${selected}`,
		);
	}
	if (selected === "A4") {
		if (!budgetAllowsA4) {
			selected = input.profile === "cinematic-high" ? "A3" : "A2";
			warnings.push("A4 I2V is disabled or outside the approved shot budget");
			reviewRequired = true;
		}
	}
	return { requested: input.requested, selected, warnings, reviewRequired };
}

export function fallbackChain(tier: MotionTier): MotionTier[] {
	const chain: MotionTier[] = ["A4", "A3", "A2", "A1", "A0"];
	const index = chain.indexOf(tier);
	return index === -1 ? ["A0"] : chain.slice(index);
}
