import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetBundle } from "../asset-bundle";
import { buildRenderLayout } from "@/lib/render/scene-builder";
import { VideoSettingsSchema } from "@/lib/project/video-settings";
import type { ResolvedElement } from "@/lib/render/types";

const execFile = promisify(execFileCallback);
const MEMORY_BLOB_URL = "http://memory.local";
const JOB_ID = "00000000-0000-4000-8000-000000000101";
const PROJECT_ID = "00000000-0000-4000-8000-000000000201";
const USER_ID = "00000000-0000-4000-8000-000000000301";
const ONE_PIXEL_PNG =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const objects = vi.hoisted(() => new Map<string, Buffer>());
const jobs = vi.hoisted(
	() =>
		new Map<
			string,
			{
				id: string;
				user_id: string;
				project_id: string;
				connector_type: "render";
				status: "pending" | "processing" | "completed" | "failed";
				request: Record<string, unknown>;
				result: unknown;
				metadata: Record<string, unknown>;
				error: string | null;
				cost_usd: number | null;
				created_at: string;
				updated_at: string;
			}
		>(),
);

vi.mock("@/lib/api/local-storage", () => ({
	putLocalObject: async (
		pathname: string,
		body: Buffer | ArrayBuffer | string | Blob,
	): Promise<string> => {
		let bytes: Buffer;
		if (typeof body === "string") bytes = Buffer.from(body);
		else if (body instanceof Blob)
			bytes = Buffer.from(await body.arrayBuffer());
		else if (body instanceof ArrayBuffer) bytes = Buffer.from(body);
		else if (body instanceof ReadableStream) {
			const reader = body.getReader();
			const chunks: Buffer[] = [];
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				chunks.push(Buffer.from(value));
			}
			bytes = Buffer.concat(chunks);
		} else bytes = Buffer.from(body);
		objects.set(pathname, bytes);
		return `${MEMORY_BLOB_URL}/${pathname}`;
	},
}));

vi.mock("@/lib/api/jobs", () => ({
	loadJobForProcessing: async (jobId: string) => jobs.get(jobId) ?? null,
	claimJob: async (jobId: string) => {
		const job = jobs.get(jobId);
		if (!job || job.status !== "pending") return false;
		job.status = "processing";
		return true;
	},
	updateJob: async (jobId: string, patch: Record<string, unknown>) => {
		const job = jobs.get(jobId);
		if (!job) throw new Error(`Unknown synthetic job ${jobId}`);
		Object.assign(job, patch, { updated_at: new Date().toISOString() });
	},
	getRenderControlJob: async () => null,
}));

vi.mock("@/lib/api/logger", () => ({
	logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const originalFetch = globalThis.fetch;

const layout = buildRenderLayout(
	[
		{
			id: "image-1",
			type: "image",
			role: "foreground",
			layer: "visual",
			sceneId: "scene-1",
			sceneNumber: 1,
			prompt: "Synthetic ARM64 project render fixture",
			url: `data:image/png;base64,${ONE_PIXEL_PNG}`,
			mediaDurationSec: 3,
			trimStartSec: 0,
			trimDurationSec: 3,
			loops: 1,
			loop: false,
			volume: 1,
			motion: "none",
		} satisfies ResolvedElement,
	],
	VideoSettingsSchema.parse({
		aspectRatio: "16:9",
		captions: false,
	}),
);

async function uploadRenderBundle(input: {
	jobId: string;
	url: string;
	size: number;
	durationSec: number;
}) {
	return AssetBundle.upload(
		"video",
		"remotion",
		[
			{
				key: "video",
				filename: "output.mp4",
				contentType: "video/mp4",
				url: input.url,
			},
		],
		{
			bytes: input.size,
			durationSec: input.durationSec,
			renderer: "remotion",
		},
		{ id: input.jobId },
	);
}

const probeStoredVideo = async () => {
	const video = objects.get(`assets/video/remotion/${JOB_ID}/output.mp4`);
	if (!video)
		throw new Error("Synthetic AssetBundle did not persist output.mp4");
	const root = await mkdtemp(path.join(tmpdir(), "openslop-project-render-"));
	const output = path.join(root, "output.mp4");
	try {
		await writeFile(output, video);
		const { stdout } = await execFile(
			process.env.OPENSLOP_FFPROBE_PATH ?? "ffprobe",
			[
				"-v",
				"error",
				"-print_format",
				"json",
				"-show_streams",
				"-show_format",
				output,
			],
			{ encoding: "utf8", timeout: 30_000 },
		);
		const probe = JSON.parse(stdout) as {
			streams?: Array<{
				codec_type?: string;
				codec_name?: string;
				width?: number;
				height?: number;
				avg_frame_rate?: string;
			}>;
			format?: { duration?: string };
		};
		const stream = probe.streams?.find((item) => item.codec_type === "video");
		const duration = Number(probe.format?.duration);
		expect(stream).toMatchObject({
			codec_name: "h264",
			width: 1280,
			height: 720,
			avg_frame_rate: "24/1",
		});
		expect(duration).toBeGreaterThan(0);
		return { bytes: video.byteLength, duration };
	} finally {
		await rm(root, { recursive: true, force: true });
	}
};

const runQueueUntilTerminal = async (
	processQueuedJob: typeof import("../process-job").processQueuedJob,
) => {
	const deadline = Date.now() + 120_000;
	while (Date.now() < deadline) {
		const delivery = await processQueuedJob(JOB_ID, {
			render: {
				backend: await import("@/lib/render/local-render").then(
					(module) => module.localRender,
				),
				loadLayout: async (userId, projectId) => {
					expect(userId).toBe(USER_ID);
					expect(projectId).toBe(PROJECT_ID);
					return layout;
				},
				uploadBundle: uploadRenderBundle,
			},
		});
		const job = jobs.get(JOB_ID);
		if (!job) throw new Error("Synthetic render job disappeared");
		if (job.status === "completed") return job;
		if (job.status === "failed")
			throw new Error(job.error ?? "Synthetic render failed");
		expect(delivery?.delaySeconds ?? 0).toBeGreaterThanOrEqual(0);
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(
		"Synthetic project render did not complete within 120 seconds",
	);
};

const runProjectRender = describe.skipIf(
	process.env.OPENSLOP_RUN_PROJECT_RENDER !== "1",
)("synthetic authenticated project render", () => {
	beforeEach(() => {
		process.env.OPENSLOP_RUNTIME_LOCAL_MODE = "1";
		process.env.OPENSLOP_RUNTIME_LOCAL_BUCKET = "synthetic-project-render";
		process.env.OPENSLOP_RUNTIME_BLOB_URL = MEMORY_BLOB_URL;
		process.env.REMOTION_BROWSER_EXECUTABLE_PATH ??= "/usr/bin/chromium";
		process.env.REMOTION_SERVE_URL ??= "/tmp/openslop-project-render-bundle";
		jobs.set(JOB_ID, {
			id: JOB_ID,
			user_id: USER_ID,
			project_id: PROJECT_ID,
			connector_type: "render",
			status: "pending",
			request: { projectId: PROJECT_ID, resolution: "720p" },
			result: null,
			metadata: {},
			error: null,
			cost_usd: null,
			created_at: new Date().toISOString(),
			updated_at: new Date().toISOString(),
		});
		vi.stubGlobal(
			"fetch",
			async (input: RequestInfo | URL, init?: RequestInit) => {
				const url = String(input);
				if (url.startsWith(`${MEMORY_BLOB_URL}/`)) {
					const pathname = url
						.slice(`${MEMORY_BLOB_URL}/`.length)
						.split("?")[0];
					const body = objects.get(pathname);
					return body
						? new Response(
								body.buffer.slice(
									body.byteOffset,
									body.byteOffset + body.byteLength,
								) as ArrayBuffer,
								{ status: 200 },
							)
						: new Response("not found", { status: 404 });
				}
				return originalFetch(input, init);
			},
		);
	});

	afterAll(() => {
		vi.unstubAllGlobals();
		jobs.clear();
		objects.clear();
	});

	it("renders an owned project through the real queue, Remotion and AssetBundle", async () => {
		const { processQueuedJob } = await import("../process-job");
		const completed = await runQueueUntilTerminal(processQueuedJob);

		expect(completed.project_id).toBe(PROJECT_ID);
		expect(completed.status).toBe("completed");
		expect(completed.result).toMatchObject({
			id: JOB_ID,
			type: "video",
			provider: "remotion",
			result: { video: "output.mp4" },
			metadata: { renderer: "remotion" },
		});
		expect(objects.has(`assets/video/remotion/${JOB_ID}/manifest.json`)).toBe(
			true,
		);
		const media = await probeStoredVideo();
		expect(media.bytes).toBeGreaterThan(0);
		expect(media.duration).toBeGreaterThan(0);
	}, 120_000);
});

void runProjectRender;
