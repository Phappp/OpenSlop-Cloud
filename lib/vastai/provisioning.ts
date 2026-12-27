import { VASTAI_POLICY, type VastAiGpuProfile } from "./policy";

export type VastAiProvisioningPlan = {
	profile: VastAiGpuProfile;
	image: string;
	diskGb: number;
	rentalType: "on-demand";
	model: string;
	modelVariant: "Distilled FP8";
	resolution: string;
	steps: number;
	autoStart: false;
	autoStop: true;
	idleTimeoutMinutes: number;
	modelVariants: readonly ["Distilled FP8"];
	compatibility: "must-verify-on-instance";
	status: "plan-only";
};

export function buildProvisioningPlan(
	profile: VastAiGpuProfile,
): VastAiProvisioningPlan {
	return {
		profile,
		image: VASTAI_POLICY.image,
		diskGb: VASTAI_POLICY.diskGb,
		rentalType: VASTAI_POLICY.rentalType,
		model: VASTAI_POLICY.model,
		modelVariant: "Distilled FP8",
		resolution: `${VASTAI_POLICY.resolution.width}x${VASTAI_POLICY.resolution.height}`,
		steps: VASTAI_POLICY.steps,
		autoStart: false,
		autoStop: true,
		idleTimeoutMinutes: VASTAI_POLICY.idleTimeoutMinutes,
		modelVariants: ["Distilled FP8"],
		compatibility: "must-verify-on-instance",
		status: "plan-only",
	};
}
