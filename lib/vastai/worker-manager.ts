import smoke from "./distilled-smoke.json";
import path from "node:path";
import { createHash } from "node:crypto";
import { VASTAI_PINNED_TEMPLATE as template } from "./deployment-template";
import { readFile } from "node:fs/promises";
import { createServiceClient } from "@/lib/supabase/service";
import { ComfyUiClient } from "./comfyui";
import { VastAiCli } from "./cli";
import { deploymentVerificationFromEnv } from "./deployment-verification";
import { MANAGED_INSTANCE_LABEL_PREFIX } from "./lifecycle";
import {
	DEFAULT_VASTAI_SETTINGS,
	settingsFromRow,
	type VastAiSettings,
} from "./settings";
import {
	checkOffer,
	buildOfferQuery,
	VASTAI_GPU_PROFILES,
	type VastAiGpuProfile,
} from "./policy";
import {
	estimateDurationScenario,
	rankOffersForBatch,
	VERIFIED_DISTILLED_RUNTIME_BENCHMARK,
} from "./runtime-estimator";
import type { VastAiInstance, VastAiOffer, VastAiWorkerMode } from "./types";
import {
	normalizePinnedWorkflow,
	validateComfyApiWorkflow,
	validateWorkflowAgainstObjectInfo,
	type ComfyApiWorkflow,
	type ComfyObjectInfo,
} from "./workflow-validator";

type ActiveWorker = {
	instanceId: number;
	baseUrl: string;
	mode: VastAiSettings["operationMode"];
	lastUsedAt: number;
	telemetry?: VastAiWorkerTelemetry;
};

export type VastAiWorkerTelemetry = {
	provisioningSeconds: number | null;
	bootstrapSeconds: number | null;
	comfyUiStartupSeconds: number | null;
	reused: boolean;
};

export type VastAiWorkerLease = {
	baseUrl: string;
	instanceId: number;
	cleanup: () => Promise<void>;
	release: () => void;
};

const locks = new Map<string, Promise<void>>();
const activeWorkers = new Map<string, ActiveWorker>();
const deadlines = new Map<number, NodeJS.Timeout>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function managedLabel(userId: string): string {
	return `${MANAGED_INSTANCE_LABEL_PREFIX}vastai-${userId.slice(0, 12)}`;
}

function calibrationLabel(userId: string): string {
	return `${MANAGED_INSTANCE_LABEL_PREFIX}calibration-${userId.slice(0, 12)}`;
}

function instanceId(instance: VastAiInstance): number | null {
	return typeof instance.id === "number" && Number.isInteger(instance.id)
		? instance.id
		: null;
}

function portFor(instance: VastAiInstance): number | null {
	const ports = instance.ports;
	if (ports && typeof ports === "object") {
		// The pinned VastAI ComfyUI image logs its API on 18188. Keep 8188
		// as a compatibility fallback for older/custom images.
		for (const internalPort of ["18188/", "8188/"]) {
			const key = Object.keys(ports).find((candidate) =>
				candidate.startsWith(internalPort),
			);
			const value = key ? ports[key] : undefined;
			if (Array.isArray(value)) {
				const port = value[0];
				if (port && typeof port === "object") {
					const hostPort = (port as { HostPort?: unknown }).HostPort;
					const parsed =
						typeof hostPort === "number" ? hostPort : Number(hostPort);
					if (Number.isInteger(parsed) && parsed > 0) return parsed;
				}
			}
		}
	}
	const direct = instance.direct_port_start;
	return typeof direct === "number" && direct > 0 ? direct : null;
}

export function resolveComfyUiEndpoint(
	instance: VastAiInstance,
): string | null {
	if (!instance.public_ipaddr) return null;
	const port = portFor(instance);
	return port ? `http://${instance.public_ipaddr}:${port}` : null;
}

async function loadSettings(userId: string): Promise<VastAiSettings> {
	try {
		const { data, error } = await createServiceClient()
			.from("vastai_settings")
			.select("*")
			.eq("user_id", userId)
			.maybeSingle();
		if (error || !data) return DEFAULT_VASTAI_SETTINGS;
		return settingsFromRow(data);
	} catch {
		// The additive migration may not have been applied on an older local
		// database. Keeping the safe manual default is preferable to renting.
		return DEFAULT_VASTAI_SETTINGS;
	}
}

function profileFor(settings: VastAiSettings): VastAiGpuProfile {
	const profile = VASTAI_GPU_PROFILES.find(
		(candidate) => candidate.id === settings.gpuPreference,
	);
	if (!profile)
		throw new Error(
			`Unsupported Vast.ai GPU profile: ${settings.gpuPreference}`,
		);
	return profile;
}

function extractInstanceId(value: unknown): number | null {
	if (typeof value === "number" && Number.isInteger(value)) return value;
	if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
	if (!value || typeof value !== "object") return null;
	for (const key of ["id", "instance_id", "new_instance_id"]) {
		const found = extractInstanceId((value as Record<string, unknown>)[key]);
		if (found !== null) return found;
	}
	for (const child of Object.values(value)) {
		const found = extractInstanceId(child);
		if (found !== null) return found;
	}
	return null;
}

async function waitForRunning(
	cli: VastAiCli,
	id: number,
	timeoutMs: number,
): Promise<VastAiInstance> {
	const started = Date.now();
	while (Date.now() - started < timeoutMs) {
		const instance = await cli.showInstance(id);
		if (!instance)
			throw new Error(`Managed Vast.ai instance ${id} disappeared`);
		if (["exited", "offline", "unknown"].includes(instance.actual_status ?? ""))
			throw new Error(
				`Vast.ai instance ${id} entered ${instance.actual_status} state`,
			);
		if (instance.actual_status === "running") return instance;
		await sleep(3_000);
	}
	throw new Error(`Vast.ai instance ${id} did not become ready before timeout`);
}

async function waitForHealth(
	baseUrl: string,
	timeoutMs: number,
): Promise<void> {
	const started = Date.now();
	let lastError: unknown;
	while (Date.now() - started < timeoutMs) {
		try {
			await new ComfyUiClient(baseUrl).systemStats();
			return;
		} catch (error) {
			lastError = error;
			await sleep(2_000);
		}
	}
	throw new Error(
		`ComfyUI health check timed out: ${lastError instanceof Error ? lastError.message : "unavailable"}`,
	);
}

async function preflightComfyUi(baseUrl: string): Promise<void> {
	const client = new ComfyUiClient(baseUrl);
	const objectInfo = (await client.objectInfo()) as ComfyObjectInfo;
	const root = path.join(process.cwd(), "scripts", "vastai");
	const t2i = normalizePinnedWorkflow(
		JSON.parse(
			await readFile(path.join(root, "flux2_t2i_api.json"), "utf8"),
		) as ComfyApiWorkflow,
		"t2i",
	);
	const i2i = JSON.parse(
		await readFile(path.join(root, "flux2_i2i_api.json"), "utf8"),
	) as ComfyApiWorkflow;
	const workflows = [
		{
			label: "T2I",
			workflow: t2i,
			kind: "t2i" as const,
			referenceCount: undefined,
		},
		...([1, 2, 3] as const).map((referenceCount) => ({
			label: `I2I(${referenceCount})`,
			workflow: normalizePinnedWorkflow(i2i, "i2i", referenceCount),
			kind: "i2i" as const,
			referenceCount,
		})),
	];
	const issues = workflows.flatMap(
		({ label, workflow, kind, referenceCount = undefined }) => [
			...validateComfyApiWorkflow(workflow, {
				kind,
				referenceCount,
			}).issues.map((issue) => `${label}: ${issue.message}`),
			...validateWorkflowAgainstObjectInfo(workflow, objectInfo).map(
				(issue) => `${label}: ${issue.message}`,
			),
		],
	);
	if (issues.length > 0)
		throw new Error(`ComfyUI workflow preflight failed: ${issues.join(" | ")}`);
}

async function bootstrap(cli: VastAiCli, id: number): Promise<void> {
	const root = path.join(process.cwd(), "scripts", "vastai");
	const files = [
		"bootstrap-comfyui.sh",
		"model-checksums.sha256",
		"flux2_t2i_api.json",
		"flux2_i2i_api.json",
	] as const;
	for (const file of files) {
		await cli.copyToInstance(
			id,
			path.join(root, file),
			`/workspace/openslop/worker/${file}`,
		);
	}
	await cli.executeShell(
		id,
		"set -e; mkdir -p /workspace/openslop/workflows; cp /workspace/openslop/worker/model-checksums.sha256 /workspace/openslop/model-checksums.sha256; cp /workspace/openslop/worker/flux2_*_api.json /workspace/openslop/workflows/; chmod +x /workspace/openslop/worker/bootstrap-comfyui.sh; VASTAI_CHECKSUM_FILE=/workspace/openslop/model-checksums.sha256 VASTAI_WORKFLOW_SOURCE=/workspace/openslop/workflows bash /workspace/openslop/worker/bootstrap-comfyui.sh",
		15 * 60_000,
	);
}

async function hasPendingVastJobs(userId: string): Promise<boolean> {
	return (await countPendingVastAiJobs(userId)) > 0;
}

export async function countPendingVastAiJobs(userId: string): Promise<number> {
	const { data, error } = await createServiceClient()
		.from("jobs")
		.select("status, request")
		.eq("user_id", userId)
		.eq("connector_type", "image")
		.in("status", ["pending", "processing"]);
	if (error)
		throw new Error(`Failed to inspect Vast.ai queue: ${error.message}`);
	return (data ?? []).filter((row) => {
		const request = row.request;
		return (
			request &&
			typeof request === "object" &&
			(request as { provider?: unknown }).provider === "vastai"
		);
	}).length;
}

// Only the four smoke outputs were verified. Never use the remaining failed
// samples for throughput or promote the partial run to a completed benchmark.
export async function matchesDistilledSmoke(
	settings: VastAiSettings,
): Promise<boolean> {
	// Lifecycle mode is independent from model/workflow compatibility. Smoke
	// evidence proves the pinned Distilled FP8 deployment, while the selected
	// mode decides whether the worker is kept, stopped, or destroyed later.
	// Keeping this gate lifecycle-agnostic prevents a valid smoke-backed
	// production request from falling through to the (intentionally unavailable)
	// full runtime benchmark merely because Settings selected Smart Auto/Stop.
	if (
		settings.gpuPreference !== "rtx-3060" ||
		settings.diskGb !== 45 ||
		process.env.VASTAI_COMFYUI_IMAGE_DIGEST !== template.imageDigest ||
		(process.env.VASTAI_COMFYUI_IMAGE ?? template.image) !== template.image
	)
		return false;
	const root = path.dirname(process.env.VASTAI_COMFYUI_WORKFLOW_JSON ?? "");
	const hash = async (file: string) =>
		createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
	const checksums: Record<string, string> = smoke.modelChecksums;
	if (
		![
			"text-to-image",
			"one-reference",
			"two-references",
			"three-references",
		].every((group) =>
			smoke.outputs.some(
				(output) =>
					output.group === group && /^[a-f0-9]{64}$/.test(output.sha256),
			),
		)
	)
		return false;
	return (
		smoke.dockerDigest === template.imageDigest &&
		smoke.modelVariant === template.modelVariant &&
		smoke.steps === template.steps &&
		smoke.resolution === template.resolution &&
		smoke.vaeTiling === template.vaeTiling &&
		smoke.concurrency === template.maxConcurrency &&
		template.modelSources.every(
			(file) => checksums[file.targetPath] === file.sha256,
		) &&
		(await hash(path.join(root, "flux2_t2i_api.json"))) ===
			smoke.workflowChecksums.t2i &&
		(await hash(path.join(root, "flux2_i2i_api.json"))) ===
			smoke.workflowChecksums.i2i
	);
}

export async function selectOffer(
	cli: VastAiCli,
	settings: VastAiSettings,
	queuedJobs: number,
	options: {
		mode: VastAiWorkerMode;
		calibrationTargetMinutes?: number;
		calibrationReferenceUploadGb?: number;
		calibrationBudgetUsd?: number;
		excludedOfferIds?: ReadonlySet<number>;
	},
): Promise<{ offer: VastAiOffer; profile: VastAiGpuProfile }> {
	const profile = profileFor(settings);
	const offers = await cli.searchOffers(
		buildOfferQuery(profile),
		settings.diskGb,
	);
	const calibration = options.mode === "calibration";
	if (
		calibration ||
		(!VERIFIED_DISTILLED_RUNTIME_BENCHMARK &&
			(await matchesDistilledSmoke(settings)))
	) {
		const budgetUsd = calibration
			? (options.calibrationBudgetUsd ?? settings.budgetUsd)
			: Math.min(
					settings.budgetUsd,
					settings.dailyBudgetUsd,
					settings.monthlyBudgetUsd,
				);
		const referenceUploadGb = calibration
			? options.calibrationReferenceUploadGb
			: Math.max(1, queuedJobs) * 0.05;
		const targetMinutes = !calibration
			? settings.maxRuntimeMinutes
			: Math.min(
					settings.maxRuntimeMinutes,
					Math.max(1, options.calibrationTargetMinutes ?? 60),
				);
		const inspect = (offer: VastAiOffer) => {
			const policy = checkOffer(offer, profile);
			if (
				!calibration &&
				(offer.gpu_name !== profile.gpuName ||
					offer.num_gpus !== 1 ||
					!(Number(offer.gpu_ram) >= 12000) ||
					!(Number(offer.cpu_ram) >= settings.minSystemRamGb * 1000) ||
					!(Number(offer.reliability) >= settings.minReliability) ||
					!(Number(offer.disk_space) >= settings.diskGb) ||
					!(
						Number(offer.dph_base ?? offer.dph_total) <=
						settings.maxPrice3060Usd
					))
			) {
				policy.eligible = false;
				policy.reasons.push(
					"missing or incompatible GPU, RAM, reliability, disk or price",
				);
			}
			const scenario = estimateDurationScenario({
				offer,
				durationMinutes: targetMinutes,
				imageCount: queuedJobs,
				referenceUploadGb,
				budgetUsd,
			});
			return { offer, policy, scenario };
		};
		const checked = offers.map(inspect);
		const candidates = checked
			.filter(
				({ offer, policy, scenario }) =>
					!options.excludedOfferIds?.has(offer.id) &&
					policy.eligible &&
					scenario.withinBudget,
			)
			.toSorted(
				(left, right) =>
					(left.scenario.estimatedTotalCostUsd ?? Number.POSITIVE_INFINITY) -
					(right.scenario.estimatedTotalCostUsd ?? Number.POSITIVE_INFINITY),
			);
		const selected = candidates[0];
		if (!selected) {
			const assessments = checked.map(({ offer, policy, scenario }) => {
				return `#${offer.id}: ${[...policy.reasons, ...(scenario.withinBudget ? [] : [`estimate $${scenario.estimatedTotalCostUsd?.toFixed(3) ?? "unknown"} exceeds $${budgetUsd.toFixed(3)}`])].join(", ")}`;
			});
			throw new Error(
				`No ${options.mode} offer satisfies the verified host and budget policy: ${assessments.join(" | ") || "no offer returned"}`,
			);
		}
		const user = await cli.showUser();
		const funds = Math.max(user.balance ?? 0, user.credit ?? 0);
		const estimate = selected.scenario.estimatedTotalCostUsd;
		if (estimate === null || estimate > budgetUsd)
			throw new Error(
				`Vast.ai estimate is outside the approved budget: $${estimate?.toFixed(3) ?? "unknown"}`,
			);
		if (funds < estimate)
			throw new Error(
				`Vast.ai available balance/credit ($${funds.toFixed(3)}) is below the rental estimate ($${estimate.toFixed(3)})`,
			);
		return { offer: selected.offer, profile };
	}
	const assessments = rankOffersForBatch({
		offers,
		profile,
		imageCount: queuedJobs,
		budgetUsd: settings.budgetUsd,
		benchmark: VERIFIED_DISTILLED_RUNTIME_BENCHMARK,
	});
	const selected = assessments.find((assessment) => assessment.eligible);
	if (!selected) {
		const reason = assessments[0]?.reasons.join("; ") || "no offer returned";
		throw new Error(
			`No verified Vast.ai offer satisfies the dynamic runtime and budget policy: ${reason}`,
		);
	}
	const offer = selected.offer;
	const estimate = selected.cost;
	const user = await cli.showUser();
	const funds = Math.max(user.balance ?? 0, user.credit ?? 0);
	if (
		!estimate.withinBudget ||
		estimate.estimatedTotalCostUsd === null ||
		estimate.estimatedTotalCostUsd > settings.budgetUsd
	)
		throw new Error(
			`Vast.ai batch estimate is outside the approved budget or incomplete: $${estimate.estimatedTotalCostUsd?.toFixed(3) ?? "unknown"}`,
		);
	if (funds < estimate.estimatedTotalCostUsd)
		throw new Error(
			`Vast.ai available balance/credit ($${funds.toFixed(3)}) is below the estimated batch cost ($${estimate.estimatedTotalCostUsd.toFixed(3)})`,
		);
	return { offer, profile };
}

async function ensureWorker(
	userId: string,
	queuedJobs: number,
	options: {
		mode: VastAiWorkerMode;
		beforeRental?: (offer: VastAiOffer, settings: VastAiSettings) => void;
		calibrationAuthorized?: boolean;
		calibrationTargetMinutes?: number;
		calibrationReferenceUploadGb?: number;
		calibrationBudgetUsd?: number;
	},
): Promise<{ worker: ActiveWorker; settings: VastAiSettings }> {
	const settings = await loadSettings(userId);
	const cli = new VastAiCli();
	if (options.mode === "calibration" && options.calibrationAuthorized !== true)
		throw new Error("Calibration rental requires explicit user authorization.");
	const label =
		options.mode === "calibration"
			? calibrationLabel(userId)
			: managedLabel(userId);
	const inventory = await cli.showInstances();
	if (options.beforeRental && inventory.length)
		throw new Error("A dedicated batch requires an empty Vast.ai inventory.");
	const existing = inventory.find((candidate) => candidate.label === label);
	if (!existing && (inventory.length || activeWorkers.has(userId)))
		throw new Error(
			"Cannot confirm a free Vast.ai worker slot. Refusing a second rental.",
		);
	const existingId = existing ? instanceId(existing) : null;
	if (existing && existingId === null)
		throw new Error("Invalid managed instance id");
	if (
		existing &&
		activeWorkers.has(userId) &&
		activeWorkers.get(userId)?.instanceId !== existingId
	)
		throw new Error("Managed instance changed during batch");
	if (
		options.mode === "calibration" &&
		activeWorkers.has(userId) &&
		activeWorkers.get(userId)?.instanceId !== existingId
	)
		throw new Error(
			"Calibration worker disappeared. Refusing a second rental.",
		);
	if (existing && existingId !== null) {
		if (
			existing.actual_status === "stopped" ||
			existing.actual_status === "frozen"
		)
			await cli.startInstance(existingId);
		const running = await waitForRunning(
			cli,
			existingId,
			Math.min(settings.maxRuntimeMinutes * 60_000, 10 * 60_000),
		);
		const baseUrl = resolveComfyUiEndpoint(running);
		if (!baseUrl)
			throw new Error(
				`Managed Vast.ai instance ${existingId} has no ComfyUI port`,
			);
		const healthStarted = Date.now();
		await waitForHealth(baseUrl, 60_000).catch(async () => {
			const bootstrapStarted = Date.now();
			await bootstrap(cli, existingId);
			const bootstrapSeconds = (Date.now() - bootstrapStarted) / 1000;
			await waitForHealth(baseUrl, 10 * 60_000);
			await preflightComfyUi(baseUrl);
			const worker = {
				instanceId: existingId,
				baseUrl,
				mode: settings.operationMode,
				lastUsedAt: Date.now(),
				telemetry: {
					provisioningSeconds: null,
					bootstrapSeconds,
					comfyUiStartupSeconds: (Date.now() - healthStarted) / 1000,
					reused: true,
				} satisfies VastAiWorkerTelemetry,
			};
			activeWorkers.set(userId, worker);
			return { worker, settings };
		});
		await preflightComfyUi(baseUrl);
		const worker = activeWorkers.get(userId) ?? {
			instanceId: existingId,
			baseUrl,
			mode: settings.operationMode,
			lastUsedAt: Date.now(),
			telemetry: {
				provisioningSeconds: null,
				bootstrapSeconds: null,
				comfyUiStartupSeconds: (Date.now() - healthStarted) / 1000,
				reused: true,
			} satisfies VastAiWorkerTelemetry,
		};
		activeWorkers.set(userId, worker);
		return { worker, settings };
	}

	if (
		options.mode !== "calibration" &&
		(!settings.autoStart || settings.rentalMode !== "auto-approved")
	)
		throw new Error(
			"Vast.ai automatic rental is disabled. Enable 'Auto Rental Within Approved Budget' in Settings before creating an image.",
		);
	const verification = deploymentVerificationFromEnv();
	if (!verification.ready)
		throw new Error(
			`Vast.ai deployment is not verified: ${verification.missing.join(", ")}`,
		);
	const { offer, profile } = await selectOffer(
		cli,
		settings,
		queuedJobs,
		options,
	);
	// Optional stricter per-batch guard, after all standard rental checks.
	options.beforeRental?.(offer, settings);
	const provisionStarted = Date.now();
	let created: unknown;
	try {
		created = await cli.createInstance({
			offerId: offer.id,
			image:
				options.mode === "production"
					? `${template.image}@${template.imageDigest}`
					: (process.env.VASTAI_COMFYUI_IMAGE ?? template.image),
			diskGb: settings.diskGb,
			label,
			direct: true,
			cancelUnavailable: true,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (
			options.mode !== "calibration" ||
			!/no_such_ask|not available/i.test(message)
		)
			throw error;
		const replacement = await selectOffer(cli, settings, queuedJobs, {
			...options,
			excludedOfferIds: new Set([offer.id]),
		});
		created = await cli.createInstance({
			offerId: replacement.offer.id,
			image:
				process.env.VASTAI_COMFYUI_IMAGE ??
				"vastai/comfy:v0.50.0-cuda-13.2-py312",
			diskGb: settings.diskGb,
			label,
			direct: true,
			cancelUnavailable: true,
		});
	}
	const id = extractInstanceId(created);
	if (id === null)
		throw new Error("Vast.ai create instance returned no instance id");
	if (options.mode === "production" && settings.operationMode === "ephemeral") {
		const remaining =
			settings.maxRuntimeMinutes * 60_000 - (Date.now() - provisionStarted);
		const timer = setTimeout(
			() => {
				void destroyAndVerify(cli, id)
					.then(() => {
						if (activeWorkers.get(userId)?.instanceId === id)
							activeWorkers.delete(userId);
					})
					.catch((error) =>
						console.error("Vast.ai deadline cleanup failed", id, error),
					);
			},
			Math.max(0, remaining),
		);
		timer.unref();
		deadlines.set(id, timer);
	}
	try {
		const running = await waitForRunning(
			cli,
			id,
			Math.min(settings.maxRuntimeMinutes * 60_000, 10 * 60_000),
		);
		const provisioningSeconds = (Date.now() - provisionStarted) / 1000;
		const baseUrl = resolveComfyUiEndpoint(running);
		if (!baseUrl)
			throw new Error(`New Vast.ai instance ${id} has no ComfyUI port`);
		const bootstrapStarted = Date.now();
		await bootstrap(cli, id);
		const bootstrapSeconds = (Date.now() - bootstrapStarted) / 1000;
		const healthStarted = Date.now();
		await waitForHealth(baseUrl, 10 * 60_000);
		await preflightComfyUi(baseUrl);
		const worker = {
			instanceId: id,
			baseUrl,
			mode: settings.operationMode,
			lastUsedAt: Date.now(),
			telemetry: {
				provisioningSeconds,
				bootstrapSeconds,
				comfyUiStartupSeconds: (Date.now() - healthStarted) / 1000,
				reused: false,
			} satisfies VastAiWorkerTelemetry,
		};
		activeWorkers.set(userId, worker);
		void profile;
		return { worker, settings };
	} catch (error) {
		await destroyAndVerify(cli, id);
		throw error;
	}
}

export async function acquireVastAiWorkerLease(
	userId: string,
	queuedJobs = 1,
	options: {
		mode?: VastAiWorkerMode;
		beforeRental?: (offer: VastAiOffer, settings: VastAiSettings) => void;
		calibrationAuthorized?: boolean;
		calibrationTargetMinutes?: number;
		calibrationReferenceUploadGb?: number;
		calibrationBudgetUsd?: number;
	} = {},
): Promise<VastAiWorkerLease> {
	const workerMode = options.mode ?? "production";
	const previous = locks.get(userId) ?? Promise.resolve();
	let releaseWaiter!: () => void;
	const current = new Promise<void>((resolve) => {
		releaseWaiter = resolve;
	});
	const chain = previous.then(() => current);
	locks.set(userId, chain);
	await previous;
	try {
		const { worker, settings } = await ensureWorker(userId, queuedJobs, {
			...options,
			mode: workerMode,
		});
		const cleanup = async () => cleanupVastAiWorker(userId, settings);
		return {
			baseUrl: worker.baseUrl,
			instanceId: worker.instanceId,
			cleanup,
			release: () => {
				releaseWaiter();
				if (locks.get(userId) === chain) locks.delete(userId);
			},
		};
	} catch (error) {
		releaseWaiter();
		if (locks.get(userId) === chain) locks.delete(userId);
		throw error;
	}
}

export async function destroyAndVerify(
	cli: VastAiCli,
	id: number,
): Promise<void> {
	// destroyInstance verifies absence in the provider inventory on each attempt.
	for (let attempt = 0; ; attempt++) {
		try {
			await cli.destroyInstance(id);
			clearTimeout(deadlines.get(id));
			deadlines.delete(id);
			return;
		} catch (error) {
			if (attempt >= 2) throw error;
			await sleep(1500);
		}
	}
}

export async function cleanupVastAiWorker(
	userId: string,
	settings = DEFAULT_VASTAI_SETTINGS,
): Promise<void> {
	if (await hasPendingVastJobs(userId)) return;
	const worker = activeWorkers.get(userId);
	if (!worker) return;
	const cli = new VastAiCli();
	if (settings.operationMode === "persistent") return;
	if (settings.operationMode === "stop")
		await cli.stopInstance(worker.instanceId);
	else await destroyAndVerify(cli, worker.instanceId);
	activeWorkers.delete(userId);
}

export function getActiveVastAiWorkerEndpoint(userId: string): string | null {
	return activeWorkers.get(userId)?.baseUrl ?? null;
}

export function getActiveVastAiWorkerTelemetry(
	userId: string,
): VastAiWorkerTelemetry | null {
	return activeWorkers.get(userId)?.telemetry ?? null;
}
