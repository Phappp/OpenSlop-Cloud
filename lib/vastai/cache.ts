/**
 * Deterministic cache identities for reference images and model artifacts.
 * The actual bytes stay in the existing asset store or instance volume; these
 * keys prevent the provisioning layer from downloading the same item twice.
 */
export function referenceImageCacheKey(input: {
	contentHash: string;
	width?: number;
	height?: number;
}): string {
	return [
		"reference",
		input.contentHash,
		input.width ?? "",
		input.height ?? "",
	].join(":");
}

export function modelCacheKey(input: {
	repository: string;
	revision?: string;
	variant: string;
}): string {
	return [
		"model",
		input.repository,
		input.revision ?? "latest",
		input.variant,
	].join(":");
}
