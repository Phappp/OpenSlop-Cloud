import { z } from "zod";
import { AssetBundle, type BundleResponse } from "./asset-bundle";
import { getRenderControlJob, updateJob, type JobRow } from "./jobs";
import type { ProcessOutcome } from "./handlers/base";
import { isTerminal } from "@/lib/gateway/base";
import {
	RenderBackendHandle,
	RenderInputProps,
	RenderRequest,
	type RenderBackend,
} from "@/lib/render/render-api";
import { renderBackend } from "@/lib/render/render-backend";
import { loadProjectRenderLayout } from "./project-render";
import type { RenderLayout } from "@/lib/render/types";

export const RenderJobMetadataSchema = z
	.object({
		backendHandle: RenderBackendHandle.optional(),
		progress: z.number().min(0).max(1).optional(),
		durationSec: z.number().positive().optional(),
		outputBytes: z.number().int().positive().optional(),
	})
	.strict();

export type RenderJobMetadata = z.infer<typeof RenderJobMetadataSchema>;
export type RenderJobRequest = z.infer<typeof RenderRequest>;

export type RenderJob = Omit<
	JobRow,
	"request" | "metadata" | "connector_type"
> & {
	connector_type: "render";
	request: RenderJobRequest;
	metadata: RenderJobMetadata;
};

export type RenderJobDependencies = {
	backend: RenderBackend;
	loadLayout: (userId: string, projectId: string) => Promise<RenderLayout>;
	uploadBundle: (input: {
		jobId: string;
		url: string;
		size: number;
		durationSec: number;
	}) => Promise<BundleResponse>;
};

const defaultUploadBundle: RenderJobDependencies["uploadBundle"] = async ({
	jobId,
	url,
	size,
	durationSec,
}) =>
	AssetBundle.upload(
		"video",
		"remotion",
		[
			{
				key: "video",
				filename: "output.mp4",
				contentType: "video/mp4",
				url,
			},
		],
		{ bytes: size, durationSec, renderer: "remotion" },
		{ id: jobId },
	);

const defaultDependencies = async (): Promise<RenderJobDependencies> => ({
	backend: await renderBackend(),
	loadLayout: loadProjectRenderLayout,
	uploadBundle: defaultUploadBundle,
});

/** One queue delivery for a server-owned project render. */
export async function processRenderJob(
	job: RenderJob,
	dependencies?: RenderJobDependencies,
): Promise<ProcessOutcome<RenderJobMetadata>> {
	const request = RenderRequest.parse(job.request);
	if (!job.project_id || job.project_id !== request.projectId)
		throw new Error(
			"Render job project scope does not match the owned project",
		);

	const deps = dependencies ?? (await defaultDependencies());
	const metadata = RenderJobMetadataSchema.parse(job.metadata);
	if (!metadata.backendHandle) {
		const layout = await deps.loadLayout(job.user_id, request.projectId);
		if (layout.series.length === 0)
			throw new Error("Project has no renderable media");
		const inputProps = RenderInputProps.parse(layout);
		const backendHandle = await deps.backend.start({
			inputProps,
			resolution: request.resolution,
		});
		return {
			kind: "pending",
			metadata: {
				backendHandle,
				progress: 0,
				durationSec: layout.totalDurationSec,
			},
		};
	}

	const progress = await deps.backend.progress(metadata.backendHandle);
	if (progress.type === "progress")
		return {
			kind: "pending",
			metadata: { ...metadata, progress: progress.progress },
		};
	if (progress.type === "error") throw new Error(progress.message);
	if (!Number.isFinite(progress.size) || progress.size <= 0)
		throw new Error("Render completed without a valid MP4 size");

	const durationSec = progress.durationSec ?? metadata.durationSec;
	if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0)
		throw new Error("Render completed without a valid duration");

	const result = await deps.uploadBundle({
		jobId: job.id,
		url: progress.url,
		size: progress.size,
		durationSec,
	});
	return {
		kind: "completed",
		result,
		costUsd: 0,
		metadata: {
			...metadata,
			progress: 1,
			outputBytes: progress.size,
			durationSec,
		},
	};
}

/** Cancels only an owner-scoped render and asks the backend to stop its work. */
export async function cancelRenderJob(
	jobId: string,
	userId: string,
	backend?: RenderBackend,
): Promise<boolean> {
	const job = await getRenderControlJob(jobId, userId);
	if (!job) return false;
	if (isTerminal(job.status)) return true;

	const metadata = RenderJobMetadataSchema.parse(job.metadata);
	if (metadata.backendHandle) {
		const activeBackend = backend ?? (await renderBackend());
		if (activeBackend.cancel)
			await activeBackend.cancel(metadata.backendHandle);
	}
	await updateJob(jobId, {
		status: "failed",
		error: "Render cancelled",
		metadata: { ...metadata, progress: 0 },
	});
	return true;
}
