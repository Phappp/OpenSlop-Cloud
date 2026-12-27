import { ExportManifestSchema, type ExportManifest } from "./contracts";
import { sha256File } from "./artifact-manifest";

export type ExportArtifactInput = { artifactId: string; filePath: string };

export async function createExportManifest(input: {
	outputId: string;
	projectId: string;
	revision: number;
	variant: ExportManifest["variant"];
	engineVersion: string;
	artifacts: readonly ExportArtifactInput[];
	renderConfig: Record<string, unknown>;
	qcRef: string;
	provenance: readonly string[];
	createdAt?: string;
}): Promise<ExportManifest> {
	const checksums: Record<string, string> = {};
	for (const artifact of input.artifacts)
		checksums[artifact.artifactId] = (
			await sha256File(artifact.filePath)
		).sha256;
	return ExportManifestSchema.parse({
		schema_version: "export.v2",
		output_id: input.outputId,
		project_id: input.projectId,
		revision: input.revision,
		variant: input.variant,
		engine_version: input.engineVersion,
		artifact_ids: input.artifacts.map((artifact) => artifact.artifactId),
		checksums,
		render_config: input.renderConfig,
		qc_ref: input.qcRef,
		provenance: input.provenance,
		created_at: input.createdAt ?? new Date().toISOString(),
	});
}
