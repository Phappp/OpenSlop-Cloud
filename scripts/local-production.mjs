import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const LOCAL_EMAIL = "local@openslop.local";
const LOCAL_BUCKET = "blob";
const SUPABASE_BINARY = path.resolve(
	"node_modules",
	process.platform === "win32"
		? "@supabase/cli-windows-x64/bin/supabase.exe"
		: "@supabase/cli/bin/supabase",
);

function fail(message) {
	console.error(`\n${message}\n`);
	process.exit(1);
}

function parseJsonOutput(output, errorMessage) {
	const jsonStart = output.indexOf("{");
	const jsonEnd = output.lastIndexOf("}");
	if (jsonStart < 0 || jsonEnd < jsonStart) fail(errorMessage);
	try {
		return JSON.parse(output.slice(jsonStart, jsonEnd + 1));
	} catch {
		fail(errorMessage);
	}
}

function currentBranch() {
	const result = spawnSync("git", ["branch", "--show-current"], {
		encoding: "utf8",
		windowsHide: true,
	});
	return result.status === 0 ? result.stdout.trim() : "";
}

function listStacks() {
	const result = spawnSync(
		SUPABASE_BINARY,
		["stack", "list", "--output-format", "json"],
		{ encoding: "utf8", windowsHide: true },
	);
	if (result.status !== 0) return [];
	const parsed = parseJsonOutput(
		result.stdout ?? "",
		"OpenSlop Supabase stack list returned invalid JSON.",
	);
	return Array.isArray(parsed.stacks) ? parsed.stacks : [];
}

function samePath(left, right) {
	return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function resolveStackId() {
	const branch = currentBranch();
	const projectRoot = process.cwd();
	const branchContext = branch ? `refs/heads/${branch}` : "";
	const matchingStack = listStacks().find(
		(stack) =>
			samePath(stack.project_root, projectRoot) &&
			(!branchContext || stack.branch_context === branchContext),
	);
	if (matchingStack?.id) {
		const configured = process.env.OPENSLOP_SUPABASE_STACK_ID;
		if (configured && configured !== matchingStack.id) {
			console.warn(
				`Ignoring OPENSLOP_SUPABASE_STACK_ID for ${configured}. Using the stack for ${branchContext}.`,
			);
		}
		return matchingStack.id;
	}

	return process.env.OPENSLOP_SUPABASE_STACK_ID;
}

function startStack(stackId) {
	const args = ["stack", "start"];
	if (stackId) args.push("--stack-id", stackId);
	args.push(
		"--runtime",
		"docker",
		"--eager",
		"--output-format",
		"json",
	);
	const result = spawnSync(
		SUPABASE_BINARY,
		args,
		{ encoding: "utf8", windowsHide: true },
	);

	if (result.status !== 0) {
		fail(
			`OpenSlop Supabase stack start failed with exit code ${result.status}.`,
		);
	}

	return parseJsonOutput(
		result.stdout ?? "",
		"OpenSlop Supabase stack start returned no usable environment.",
	);
}

async function verifyInfrastructure(env) {
	const apiUrl = env.API_URL;
	const secretKey = env.SECRET_KEY;
	const serviceHeaders = {
		apikey: secretKey,
		Authorization: `Bearer ${secretKey}`,
	};

	for (const endpoint of ["/rest/v1/", "/auth/v1/health"]) {
		const response = await fetch(`${apiUrl}${endpoint}`, {
			headers: serviceHeaders,
		});
		if (!response.ok) {
			throw new Error(
				`OpenSlop Supabase endpoint ${endpoint} returned ${response.status}.`,
			);
		}
	}

	const bucketResponse = await fetch(`${apiUrl}/storage/v1/bucket`, {
		headers: serviceHeaders,
	});
	if (!bucketResponse.ok) {
		throw new Error(
			`OpenSlop Supabase storage returned ${bucketResponse.status} while listing buckets.`,
		);
	}

	const buckets = await bucketResponse.json();
	if (!Array.isArray(buckets)) {
		throw new Error(
			"OpenSlop Supabase storage returned an invalid bucket list.",
		);
	}

	if (!buckets.some((bucket) => bucket.id === LOCAL_BUCKET)) {
		const createResponse = await fetch(`${apiUrl}/storage/v1/bucket`, {
			method: "POST",
			headers: {
				...serviceHeaders,
				"content-type": "application/json",
			},
			body: JSON.stringify({
				id: LOCAL_BUCKET,
				name: LOCAL_BUCKET,
				public: true,
			}),
		});
		if (!createResponse.ok) {
			throw new Error(
				`OpenSlop Supabase storage could not create bucket ${LOCAL_BUCKET} (${createResponse.status}).`,
			);
		}
	}

	const supabase = createClient(apiUrl, secretKey);
	const { error } = await supabase.auth.admin.createUser({
		email: LOCAL_EMAIL,
		email_confirm: true,
	});
	if (error && error.code !== "email_exists") {
		throw new Error(
			`OpenSlop local user initialization failed: ${error.message}`,
		);
	}
}

let activeStackId = resolveStackId();
const stack = startStack(activeStackId);
activeStackId = stack.id ?? activeStackId;
if (!activeStackId) fail("OpenSlop Supabase stack did not return an id.");
const supabaseEnv = stack.env;
if (!supabaseEnv?.API_URL || !supabaseEnv.ANON_KEY || !supabaseEnv.SECRET_KEY) {
	fail("OpenSlop Supabase stack returned incomplete environment data.");
}

if (!fs.existsSync(path.resolve(".next", "BUILD_ID"))) {
	fail(
		"The production build is missing. Run npm run build before this launcher.",
	);
}
if (!fs.existsSync(path.resolve(".remotion", "bundle"))) {
	fail(
		"The Remotion bundle is missing. Run the official local preparation first.",
	);
}

try {
	await verifyInfrastructure(supabaseEnv);
} catch (error) {
	fail(
		error instanceof Error
			? error.message
			: "OpenSlop infrastructure verification failed.",
	);
}

console.log(`OpenSlop production Supabase ready at ${supabaseEnv.API_URL}`);
const runtimePort = process.env.PORT ?? "3000";
console.log(
	`OpenSlop production runtime starting on http://localhost:${runtimePort}`,
);

const nextCommand = "npx";
const nextMode =
	process.env.OPENSLOP_NEXT_MODE === "development" ? "dev" : "start";
const next = spawn(nextCommand, ["next", nextMode, "-H", "localhost", "-p", runtimePort], {
	stdio: "inherit",
	shell: process.platform === "win32",
	env: {
		...process.env,
		OPENSLOP_RUNTIME_LOCAL_MODE: "1",
		OPENSLOP_RUNTIME_SUPABASE_URL: supabaseEnv.API_URL,
		OPENSLOP_RUNTIME_SUPABASE_ANON_KEY: supabaseEnv.ANON_KEY,
		OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY: supabaseEnv.SECRET_KEY,
		OPENSLOP_RUNTIME_LOCAL_BUCKET: LOCAL_BUCKET,
		OPENSLOP_RUNTIME_BLOB_URL: `${supabaseEnv.API_URL}/storage/v1/object/public/${LOCAL_BUCKET}`,
		NEXT_PUBLIC_OPENSLOP_LOCAL: "1",
		NEXT_PUBLIC_SUPABASE_URL: supabaseEnv.API_URL,
		NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseEnv.ANON_KEY,
		SUPABASE_SECRET_KEY: supabaseEnv.SECRET_KEY,
		NEXT_PUBLIC_LOCAL_BUCKET: LOCAL_BUCKET,
		REMOTION_SERVE_URL: path.resolve(".remotion", "bundle"),
		NEXT_PUBLIC_BLOB_URL: `${supabaseEnv.API_URL}/storage/v1/object/public/${LOCAL_BUCKET}`,
	},
});

let shuttingDown = false;
const stopStack = () => {
	if (shuttingDown) return;
	shuttingDown = true;
	spawnSync(
		SUPABASE_BINARY,
		["stack", "stop", "--stack-id", activeStackId, "--yes"],
		{
			stdio: "inherit",
			windowsHide: true,
		},
	);
};

process.on("SIGINT", () => next.kill("SIGINT"));
process.on("SIGTERM", () => next.kill("SIGTERM"));
next.on("exit", (code) => {
	stopStack();
	process.exit(code ?? 1);
});
