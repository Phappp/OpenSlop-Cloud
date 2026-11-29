import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4310;
const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_DIAGNOSTIC_BYTES = 32 * 1024;
const RUNTIME_NAMES = [
	"OPENSLOP_RUNTIME_LOCAL_MODE",
	"OPENSLOP_RUNTIME_SUPABASE_URL",
	"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
	"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
	"OPENSLOP_RUNTIME_LOCAL_BUCKET",
	"OPENSLOP_RUNTIME_BLOB_URL",
	"NEXT_PUBLIC_OPENSLOP_LOCAL",
	"NEXT_PUBLIC_SUPABASE_URL",
	"NEXT_PUBLIC_SUPABASE_ANON_KEY",
	"NEXT_PUBLIC_LOCAL_BUCKET",
	"NEXT_PUBLIC_BLOB_URL",
	"SUPABASE_SECRET_KEY",
	"SUPABASE_SERVICE_ROLE_KEY",
	"SERVICE_ROLE_KEY",
	"OPENAI_API_KEY",
	"ANTHROPIC_API_KEY",
	"RUNWARE_API_KEY",
	"ELEVENLABS_API_KEY",
	"CARTESIA_API_KEY",
	"BLOB_READ_WRITE_TOKEN",
	"REMOTION_AWS_ACCESS_KEY_ID",
	"REMOTION_AWS_SECRET_ACCESS_KEY",
];

const inheritedNames = [
	"CI",
	"HOME",
	"LANG",
	"LC_ALL",
	"NODE_OPTIONS",
	"PATH",
	"PWD",
	"SYSTEMROOT",
	"TEMP",
	"TMP",
	"TMPDIR",
	"USER",
	"USERPROFILE",
	"WINDIR",
	"ComSpec",
	"PATHEXT",
];

const sleep = (milliseconds) =>
	new Promise((resolve) => setTimeout(resolve, milliseconds));

function appendBounded(current, chunk) {
	const next = `${current}${chunk}`;
	return next.length <= MAX_DIAGNOSTIC_BYTES
		? next
		: next.slice(next.length - MAX_DIAGNOSTIC_BYTES);
}

/** Redact values before diagnostics are written to a public CI log. */
export function redactDiagnosticText(text, sensitiveValues = []) {
	let redacted = String(text ?? "");
	const values = [...new Set(sensitiveValues.filter(Boolean))].sort(
		(a, b) => b.length - a.length,
	);
	for (const value of values)
		redacted = redacted.split(value).join("[REDACTED]");

	return redacted
		.replace(/(Bearer\s+)[^\s,;]+/gi, "$1[REDACTED]")
		.replace(
			/((?:OPENSLOP_RUNTIME_|NEXT_PUBLIC_|SUPABASE_|SERVICE_ROLE_|(?:OPENAI|ANTHROPIC|RUNWARE|ELEVENLABS|CARTESIA)_|BLOB_READ_WRITE_TOKEN|REMOTION_AWS_)[A-Z0-9_]*\s*=\s*)[^\s,;"']+/gi,
			"$1[REDACTED]",
		)
		.replace(/\b(?:sk|ghp|github_pat)-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]");
}

function exitSnapshot({
	code = null,
	signal = null,
	spawnError = null,
	terminated = false,
	stdout = "",
	stderr = "",
} = {}) {
	return { code, signal, spawnError, terminated, stdout, stderr };
}

/**
 * Spawn one owned child without a shell and retain only bounded output.
 * The caller must use terminateManagedProcess in a finally block.
 */
export function spawnManagedProcess({
	command,
	args = [],
	cwd,
	env,
	sensitiveValues = [],
}) {
	let stdout = "";
	let stderr = "";
	let spawnError = null;
	let snapshot = null;
	const child = spawn(command, args, {
		cwd,
		env,
		stdio: ["ignore", "pipe", "pipe"],
		shell: false,
		detached: process.platform !== "win32",
		windowsHide: true,
	});

	child.stdout?.setEncoding("utf8");
	child.stderr?.setEncoding("utf8");
	child.stdout?.on("data", (chunk) => {
		stdout = appendBounded(stdout, chunk);
	});
	child.stderr?.on("data", (chunk) => {
		stderr = appendBounded(stderr, chunk);
	});

	const exitPromise = new Promise((resolve) => {
		const finish = (next) => {
			if (snapshot) return;
			snapshot = next;
			resolve(next);
		};
		child.once("error", (error) => {
			spawnError = error;
			finish(exitSnapshot({ spawnError: error.message, stdout, stderr }));
		});
		child.once("close", (code, signal) => {
			finish(
				exitSnapshot({
					code,
					signal,
					spawnError: spawnError?.message,
					stdout,
					stderr,
				}),
			);
		});
	});

	return {
		child,
		pid: child.pid,
		isRunning: () => snapshot === null,
		getExitSnapshot: () => snapshot,
		waitForExit: () => exitPromise,
		getDiagnostics: (additionalSensitiveValues = []) =>
			redactDiagnosticText(`stdout:\n${stdout}\nstderr:\n${stderr}`, [
				...sensitiveValues,
				...additionalSensitiveValues,
			]),
	};
}

function probePort(host, port) {
	return new Promise((resolve) => {
		const socket = createConnection({ host, port });
		let settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(value);
		};
		socket.once("connect", () => finish(true));
		socket.once("error", () => finish(false));
		socket.setTimeout(250, () => finish(false));
	});
}

export async function waitForPort({
	managed,
	host,
	port,
	timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const exit = managed.getExitSnapshot();
		if (exit) {
			throw new Error(
				`Process exited before readiness (code=${exit.code ?? "null"}, signal=${exit.signal ?? "null"}).\n${managed.getDiagnostics()}`,
			);
		}
		if (await probePort(host, port)) return;
		await sleep(100);
	}
	throw new Error(
		`Process readiness timed out after ${timeoutMs}ms on ${host}:${port}.\n${managed.getDiagnostics()}`,
	);
}

export async function waitForHttp({
	managed,
	url,
	timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
	const deadline = Date.now() + timeoutMs;
	let lastError = "";
	while (Date.now() < deadline) {
		const exit = managed.getExitSnapshot();
		if (exit) {
			throw new Error(
				`Process exited before HTTP readiness (code=${exit.code ?? "null"}, signal=${exit.signal ?? "null"}).\n${managed.getDiagnostics()}`,
			);
		}
		try {
			const response = await fetch(url, { redirect: "manual" });
			return {
				status: response.status,
				headers: Object.fromEntries(response.headers.entries()),
				body: await response.text(),
			};
		} catch (error) {
			lastError = error instanceof Error ? error.message : String(error);
			await sleep(100);
		}
	}
	throw new Error(`HTTP readiness timed out for ${url}: ${lastError}`);
}

async function waitForPortClosed(host, port, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!(await probePort(host, port))) return;
		await sleep(50);
	}
	throw new Error(`Owned port ${host}:${port} remained bound after cleanup`);
}

export async function terminateManagedProcess(managed) {
	if (!managed.isRunning()) {
		return { ...(await managed.waitForExit()), terminated: false };
	}

	const pid = managed.pid;
	if (pid) {
		if (process.platform === "win32") {
			const killer = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
				stdio: "ignore",
				windowsHide: true,
			});
			await new Promise((resolve) => killer.once("close", resolve));
		} else {
			try {
				process.kill(-pid, "SIGTERM");
			} catch {
				try {
					process.kill(pid, "SIGTERM");
				} catch {
					// The child exited between the state check and the signal.
				}
			}
		}
	}

	const firstExit = await Promise.race([
		managed.waitForExit(),
		sleep(2_000).then(() => null),
	]);
	if (firstExit) return { ...firstExit, terminated: true };

	if (pid && process.platform !== "win32") {
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// The child exited before escalation.
			}
		}
	}
	return { ...(await managed.waitForExit()), terminated: true };
}

function childEnvironment(overrides) {
	const env = {};
	for (const name of inheritedNames) {
		if (process.env[name] !== undefined) env[name] = process.env[name];
	}
	env.NODE_ENV = "production";
	env.NEXT_TELEMETRY_DISABLED = "1";
	for (const name of RUNTIME_NAMES) delete env[name];
	for (const [name, value] of Object.entries(overrides)) {
		if (value === undefined) delete env[name];
		else env[name] = value;
	}
	return env;
}

function assertSafeResponse(response, expectedStatus) {
	if (response.status !== expectedStatus) {
		throw new Error(`Unexpected runtime-config status ${response.status}`);
	}
	if (expectedStatus === 200) {
		if (!/no-store/i.test(response.headers["cache-control"] ?? "")) {
			throw new Error("Runtime-config response is not no-store");
		}
		if (
			(response.headers["x-content-type-options"] ?? "").toLowerCase() !==
			"nosniff"
		) {
			throw new Error("Runtime-config response is missing nosniff");
		}
	}
}

function parsePublicConfig(response, expected) {
	let body;
	try {
		body = JSON.parse(response.body);
	} catch {
		throw new Error("Runtime-config response was not JSON");
	}
	if (
		body.supabaseUrl !== expected.OPENSLOP_RUNTIME_SUPABASE_URL ||
		body.supabaseAnonKey !== expected.OPENSLOP_RUNTIME_SUPABASE_ANON_KEY ||
		body.blobBaseUrl !== expected.OPENSLOP_RUNTIME_BLOB_URL ||
		body.localBucket !== expected.OPENSLOP_RUNTIME_LOCAL_BUCKET ||
		body.localMode !== (expected.OPENSLOP_RUNTIME_LOCAL_MODE === "1")
	) {
		throw new Error(
			"Runtime-config response did not match synthetic configuration",
		);
	}
}

export function containsSensitiveValue(text, sensitiveValues) {
	return sensitiveValues.some(
		(value) =>
			typeof value === "string" && value.length > 0 && text.includes(value),
	);
}

export function containsBuildId(html, buildId) {
	return buildId.length > 0 && html.includes(buildId);
}

function sameOriginRedirect(response, baseUrl) {
	const location = response.headers.location;
	if (!location)
		throw new Error(`Redirect ${response.status} did not include a location`);
	const target = new URL(location, baseUrl);
	if (target.origin !== new URL(baseUrl).origin) {
		throw new Error("Runtime smoke redirect left the loopback origin");
	}
	return target;
}

async function readPage({ managed, url, timeoutMs }) {
	let current = url;
	let initialStatus = null;
	for (let redirects = 0; redirects < 4; redirects += 1) {
		const response = await waitForHttp({ managed, url: current, timeoutMs });
		initialStatus ??= response.status;
		if (response.status >= 300 && response.status < 400) {
			current = sameOriginRedirect(response, url).toString();
			continue;
		}
		return { ...response, initialStatus };
	}
	throw new Error(`Too many same-origin redirects for ${url}`);
}

function extractAssetUrls(html) {
	const assets = new Set();
	const pattern = /\/(?:_next\/static\/)[^"'\s>]+\.(?:js|css)(?:\?[^"'\s>]*)?/g;
	for (const match of html.matchAll(pattern))
		assets.add(match[0].replaceAll("\\/", "/"));
	return [...assets];
}

async function validatePages({
	managed,
	baseUrl,
	buildId,
	rootDir,
	timeoutMs,
	sensitiveValues,
}) {
	const login = await readPage({ managed, url: `${baseUrl}/login`, timeoutMs });
	const shell = await readPage({ managed, url: `${baseUrl}/`, timeoutMs });
	for (const page of [login, shell]) {
		if (page.status !== 200)
			throw new Error(`Unexpected page status ${page.status}`);
		if (containsSensitiveValue(page.body, sensitiveValues)) {
			throw new Error("Sensitive value appeared in an HTML response");
		}
	}

	if (!containsBuildId(login.body, buildId)) {
		throw new Error("Login HTML did not reference the compiled BUILD_ID");
	}
	const assets = extractAssetUrls(`${login.body}\n${shell.body}`);
	const javascript = assets.find(
		(asset) => asset.endsWith(".js") || asset.includes(".js?"),
	);
	if (!javascript)
		throw new Error("No JavaScript asset URL was found in production HTML");
	const stylesheet = assets.find(
		(asset) => asset.endsWith(".css") || asset.includes(".css?"),
	);
	if (!stylesheet)
		throw new Error("No CSS asset URL was found in production HTML");
	const assetsToCheck = [
		...new Set([...assets.slice(0, 4), javascript, stylesheet]),
	];
	for (const asset of assetsToCheck) {
		const response = await waitForHttp({
			managed,
			url: `${baseUrl}${asset}`,
			timeoutMs,
		});
		if (response.status !== 200 || response.body.length === 0) {
			throw new Error(`Compiled asset was not served: ${asset.split("?")[0]}`);
		}
		if (containsSensitiveValue(response.body, sensitiveValues)) {
			throw new Error("Sensitive value appeared in a compiled asset");
		}
	}
	if (existsSync(path.join(rootDir, "public", "grain.png"))) {
		const asset = await waitForHttp({
			managed,
			url: `${baseUrl}/grain.png`,
			timeoutMs,
		});
		if (asset.status !== 200 || asset.body.length === 0) {
			throw new Error("Public grain asset was not served");
		}
		if (containsSensitiveValue(asset.body, sensitiveValues)) {
			throw new Error("Sensitive value appeared in a public asset");
		}
	}
	return {
		loginInitialStatus: login.initialStatus,
		loginFinalStatus: login.status,
		shellInitialStatus: shell.initialStatus,
		shellFinalStatus: shell.status,
		assetCount: assets.length,
		javascriptAssetFound: Boolean(javascript),
		stylesheetAssetFound: Boolean(stylesheet),
	};
}

const configA = {
	OPENSLOP_RUNTIME_LOCAL_MODE: "1",
	OPENSLOP_RUNTIME_SUPABASE_URL: "http://127.0.0.1:55101",
	OPENSLOP_RUNTIME_SUPABASE_ANON_KEY: "anon-cloud-first-a",
	OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY: "synthetic-secret-cloud-first-a",
	OPENSLOP_RUNTIME_LOCAL_BUCKET: "cloud-first-a",
	OPENSLOP_RUNTIME_BLOB_URL:
		"http://127.0.0.1:55101/storage/v1/object/public/cloud-first-a",
};

const configB = {
	OPENSLOP_RUNTIME_LOCAL_MODE: "0",
	OPENSLOP_RUNTIME_SUPABASE_URL: "http://127.0.0.1:55102",
	OPENSLOP_RUNTIME_SUPABASE_ANON_KEY: "anon-cloud-first-b",
	OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY: "synthetic-secret-cloud-first-b",
	OPENSLOP_RUNTIME_LOCAL_BUCKET: "cloud-first-b",
	OPENSLOP_RUNTIME_BLOB_URL:
		"http://127.0.0.1:55102/storage/v1/object/public/cloud-first-b",
};

export function sensitiveValuesFor(config) {
	return Object.values(config).filter(
		(value) => typeof value === "string" && value.includes("synthetic"),
	);
}

async function runVariant({
	name,
	config,
	expectedStatus,
	options,
	validatePagesFor,
}) {
	const { rootDir, host, port, timeoutMs } = options;
	const nextCli = path.join(
		rootDir,
		"node_modules",
		"next",
		"dist",
		"bin",
		"next",
	);
	if (!existsSync(nextCli))
		throw new Error("Installed Next.js CLI was not found");
	const managed = spawnManagedProcess({
		command: process.execPath,
		args: [nextCli, "start", "-H", host, "-p", String(port)],
		cwd: rootDir,
		env: childEnvironment(config),
		sensitiveValues: sensitiveValuesFor(config),
	});
	try {
		await waitForPort({ managed, host, port, timeoutMs });
		const runtime = await waitForHttp({
			managed,
			url: `http://${host}:${port}/api/runtime-config`,
			timeoutMs,
		});
		assertSafeResponse(runtime, expectedStatus);
		if (containsSensitiveValue(runtime.body, sensitiveValuesFor(config))) {
			throw new Error("Sensitive value appeared in runtime configuration");
		}
		if (expectedStatus === 200) {
			parsePublicConfig(runtime, config);
		}
		const pageSummary = validatePagesFor
			? await validatePages({
					managed,
					baseUrl: `http://${host}:${port}`,
					buildId: options.buildId,
					rootDir,
					timeoutMs,
					sensitiveValues: sensitiveValuesFor(config),
				})
			: undefined;
		return { name, runtimeStatus: runtime.status, pageSummary };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(
			`${name} runtime smoke failed: ${message}\n${managed.getDiagnostics()}`,
		);
	} finally {
		await terminateManagedProcess(managed);
		await waitForPortClosed(host, port, timeoutMs);
	}
}

export async function runRuntimeSmoke({
	rootDir = process.cwd(),
	host = DEFAULT_HOST,
	port = DEFAULT_PORT,
	timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
	const buildIdPath = path.join(rootDir, ".next", "BUILD_ID");
	if (!existsSync(buildIdPath))
		throw new Error("Production BUILD_ID was not found");
	const buildId = readFileSync(buildIdPath, "utf8").trim();
	if (!buildId) throw new Error("Production BUILD_ID was empty");
	const options = { rootDir, host, port, timeoutMs, buildId };
	const variants = [
		{
			name: "synthetic-a",
			config: configA,
			expectedStatus: 200,
			validatePagesFor: true,
		},
		{
			name: "synthetic-b",
			config: configB,
			expectedStatus: 200,
			validatePagesFor: true,
		},
		{
			name: "missing-required-value",
			config: { ...configA, OPENSLOP_RUNTIME_SUPABASE_URL: undefined },
			expectedStatus: 503,
		},
		{
			name: "invalid-local-mode",
			config: { ...configA, OPENSLOP_RUNTIME_LOCAL_MODE: "invalid" },
			expectedStatus: 503,
		},
	];
	const results = [];
	for (const variant of variants) {
		results.push(await runVariant({ ...variant, options }));
	}
	return { buildId, results };
}

const isCli =
	process.argv[1] &&
	pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isCli) {
	runRuntimeSmoke()
		.then((summary) => {
			console.log(
				JSON.stringify({
					event: "runtime_smoke_pass",
					buildId: summary.buildId,
					variants: summary.results.map(
						({ name, runtimeStatus, pageSummary }) => ({
							name,
							runtimeStatus,
							pageSummary,
						}),
					),
				}),
			);
		})
		.catch((error) => {
			console.error(
				JSON.stringify({
					event: "runtime_smoke_failed",
					message: redactDiagnosticText(
						error instanceof Error ? error.message : String(error),
					),
				}),
			);
			process.exitCode = 1;
		});
}
