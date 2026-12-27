import { VASTAI_POLICY } from "./policy";

export const VASTAI_PINNED_TEMPLATE = {
	image: "vastai/comfy:v0.50.0-cuda-13.2-py312",
	imageDigest:
		"sha256:5b99dcfcf266b93772ac0f40d2188e185975acfd3e69209f005794fb20e7b10e",
	model: VASTAI_POLICY.model,
	modelRepository: "three pinned ComfyUI model sources",
	modelRevision: "per-file revisions",
	modelLicense: "Apache-2.0",
	modelLicenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
	modelVariant: "Distilled FP8",
	resolution: "1024x576",
	steps: 4,
	batchSize: 1,
	vaeTiling: true,
	maxConcurrency: 1,
	customNodes: [] as Array<{ revision: string }>,
	// The default Ephemeral worker installs one variant only. Q4/Q5 are
	// compatibility candidates and require a separate verified manifest.
	modelFiles: [
		"diffusion_models/flux-2-klein-4b-fp8.safetensors",
		"text_encoders/qwen_3_4b.safetensors",
		"vae/flux2-vae.safetensors",
	],
	modelSources: [
		{
			repository: "black-forest-labs/FLUX.2-klein-4b-fp8",
			revision: "5b4408e59397a4a37ccb46afe426d8ed86379441",
			sourcePath: "flux-2-klein-4b-fp8.safetensors",
			targetPath: "diffusion_models/flux-2-klein-4b-fp8.safetensors",
			sizeBytes: 4_070_624_520,
			sha256:
				"97ed34fe0567e436200f2faee3939b88f2b5d99f8af2a4dc16532c4245c0ccb6",
		},
		{
			repository: "Comfy-Org/z_image_turbo",
			revision: "429cce00bd1829a3dfd6c57c3204772542876215",
			sourcePath: "split_files/text_encoders/qwen_3_4b.safetensors",
			targetPath: "text_encoders/qwen_3_4b.safetensors",
			sizeBytes: 8_044_982_048,
			sha256:
				"6c671498573ac2f7a5501502ccce8d2b08ea6ca2f661c458e708f36b36edfc5a",
		},
		{
			repository: "Comfy-Org/flux2-dev",
			revision: "ca4ac7c84eb42f3200fffc85b5fbee67129e6ffa",
			sourcePath: "split_files/vae/flux2-vae.safetensors",
			targetPath: "vae/flux2-vae.safetensors",
			sizeBytes: 336_213_556,
			sha256:
				"d64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5",
		},
	],
	modelChecksums: {
		"diffusion_models/flux-2-klein-4b-fp8.safetensors":
			"97ed34fe0567e436200f2faee3939b88f2b5d99f8af2a4dc16532c4245c0ccb6",
		"text_encoders/qwen_3_4b.safetensors":
			"6c671498573ac2f7a5501502ccce8d2b08ea6ca2f661c458e708f36b36edfc5a",
		"vae/flux2-vae.safetensors":
			"d64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5",
	},
	bootstrap: "scripts/vastai/bootstrap-comfyui.sh",
	workflowFiles: ["flux2_t2i_api.json", "flux2_i2i_api.json"],
	checksumPolicy: "fail-before-rental",
};

export type VastAiDeploymentTemplate = typeof VASTAI_PINNED_TEMPLATE;

export function deploymentTemplate(): VastAiDeploymentTemplate {
	return structuredClone(VASTAI_PINNED_TEMPLATE);
}
