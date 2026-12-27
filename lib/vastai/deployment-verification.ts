import { existsSync } from "node:fs";
import path from "node:path";
import { VASTAI_PINNED_TEMPLATE } from "./deployment-template";
import { validatePinnedWorkflowFiles } from "./workflow-validator";

export type DeploymentVerification = {
	ready: boolean;
	missing: string[];
	verified: string[];
};

const sha256 = /^[a-f0-9]{64}$/i;

export function verifyDeployment(input: {
	imageDigest?: string;
	modelChecksums?: Record<string, string>;
	customNodeRevision?: string;
	licenseAcknowledged?: string;
	workflowPath?: string;
}): DeploymentVerification {
	const missing: string[] = [];
	const verified: string[] = [];
	if (!input.imageDigest?.startsWith("sha256:"))
		missing.push("container image digest");
	else verified.push("container image digest");
	for (const file of VASTAI_PINNED_TEMPLATE.modelFiles) {
		const checksum = input.modelChecksums?.[file];
		const expected =
			VASTAI_PINNED_TEMPLATE.modelChecksums[
				file as keyof typeof VASTAI_PINNED_TEMPLATE.modelChecksums
			];
		if (!checksum || !sha256.test(checksum))
			missing.push(`model checksum: ${file}`);
		else if (expected && checksum.toLowerCase() !== expected.toLowerCase())
			missing.push(`model checksum mismatch: ${file}`);
		else verified.push(`model checksum: ${file}`);
	}
	const customNode = VASTAI_PINNED_TEMPLATE.customNodes[0];
	if (customNode) {
		if (input.customNodeRevision !== customNode.revision)
			missing.push("custom node pinned revision");
		else verified.push("custom node pinned revision");
	}
	if (input.licenseAcknowledged !== VASTAI_PINNED_TEMPLATE.modelLicense)
		missing.push("model license acknowledgement");
	else verified.push("model license acknowledgement");
	if (!input.workflowPath || !existsSync(input.workflowPath))
		missing.push("verified workflow JSON");
	else {
		const workflowRoot = path.dirname(input.workflowPath);
		const workflowIssues = validatePinnedWorkflowFiles(workflowRoot);
		if (workflowIssues.length > 0)
			missing.push(
				`workflow validation: ${workflowIssues.map((issue) => issue.message).join("; ")}`,
			);
		else verified.push("verified workflow JSON");
	}
	return { ready: missing.length === 0, missing, verified };
}

export function deploymentVerificationFromEnv(): DeploymentVerification {
	let modelChecksums: Record<string, string> = {};
	try {
		modelChecksums = JSON.parse(
			process.env.VASTAI_MODEL_CHECKSUMS_JSON ?? "{}",
		) as Record<string, string>;
	} catch {
		modelChecksums = {};
	}
	return verifyDeployment({
		imageDigest: process.env.VASTAI_COMFYUI_IMAGE_DIGEST,
		modelChecksums,
		customNodeRevision: process.env.VASTAI_GGUF_REVISION,
		licenseAcknowledged: process.env.VASTAI_MODEL_LICENSE_ACK,
		workflowPath: process.env.VASTAI_COMFYUI_WORKFLOW_JSON,
	});
}
