export type Flux2VariantStatus = "unverified" | "compatible" | "incompatible";

export const FLUX2_KLEIN_COMPATIBILITY = [
	{
		id: "Q5_K_M",
		status: "compatible",
		requirement: "GGUF loader/node must be present",
	},
	{
		id: "Q4_K_M",
		status: "compatible",
		requirement: "GGUF loader/node must be present",
	},
	{
		id: "FP8",
		status: "compatible",
		requirement: "FP8 checkpoint/node must be present",
	},
	{
		id: "CPU offload",
		status: "unverified",
		requirement: "offload-compatible workflow and host RAM",
	},
] as const satisfies ReadonlyArray<{
	id: string;
	status: Flux2VariantStatus;
	requirement: string;
}>;

export type Flux2Variant = (typeof FLUX2_KLEIN_COMPATIBILITY)[number];

export type Flux2VariantRecord = {
	id: string;
	status: Flux2VariantStatus;
	requirement: string;
};

export function assertFlux2VariantVerified(
	variant: Flux2VariantRecord,
): asserts variant is Flux2VariantRecord & { status: "compatible" } {
	if (variant.status !== "compatible") {
		throw new Error(
			`FLUX.2 Klein ${variant.id} is not verified on this ComfyUI instance; run the compatibility benchmark first.`,
		);
	}
}
