import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

export const LOCAL_EMAIL = "local@openslop.local";
export const DEFAULT_STACK_ID =
	"0727eab550f5c8044459f1f4d7d9f02452628f99ad3a0762a939381dfe387b85";

const STACK_ID = process.env.OPENSLOP_SUPABASE_STACK_ID ?? DEFAULT_STACK_ID;
const SUPABASE_BINARY = path.resolve(
	"node_modules",
	process.platform === "win32"
		? "@supabase/cli-windows-x64/bin/supabase.exe"
		: "@supabase/cli/bin/supabase",
);

export function validatePasswordInput(password, confirmation) {
	if (password.length < 8) {
		return "Password must be at least 8 characters.";
	}
	if (password !== confirmation) {
		return "Passwords do not match.";
	}
	return null;
}

function stopStack() {
	spawnSync(
		SUPABASE_BINARY,
		["stack", "stop", "--stack-id", STACK_ID, "--yes"],
		{ stdio: "ignore", windowsHide: true },
	);
}

function startStack() {
	const result = spawnSync(
		SUPABASE_BINARY,
		[
			"stack",
			"start",
			"--stack-id",
			STACK_ID,
			"--runtime",
			"docker",
			"--eager",
			"--output-format",
			"json",
		],
		{
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			windowsHide: true,
		},
	);

	if (result.status !== 0) {
		throw new Error(
			"OpenSlop Supabase could not be started for password setup.",
		);
	}

	const output = result.stdout ?? "";
	const jsonStart = output.indexOf('{"id":');
	const jsonEnd = output.lastIndexOf("}");
	if (jsonStart < 0 || jsonEnd < jsonStart) {
		throw new Error("OpenSlop Supabase returned no usable environment.");
	}

	try {
		return JSON.parse(output.slice(jsonStart, jsonEnd + 1));
	} catch {
		throw new Error("OpenSlop Supabase returned invalid environment data.");
	}
}

function readHidden(prompt) {
	if (!process.stdin.isTTY || !process.stdin.setRawMode) {
		return Promise.reject(
			new Error("Password setup requires an interactive terminal."),
		);
	}

	return new Promise((resolve, reject) => {
		let value = "";
		let settled = false;
		const cleanup = () => {
			process.stdin.setRawMode(false);
			process.stdin.pause();
			process.stdin.removeListener("data", onData);
		};
		const finish = (callback, result) => {
			if (settled) return;
			settled = true;
			cleanup();
			process.stdout.write("\n");
			callback(result);
		};
		const onData = (chunk) => {
			const input = chunk.toString("utf8");
			if (input === "\u0003") {
				finish(reject, new Error("Password setup cancelled."));
				return;
			}
			if (input === "\r" || input === "\n") {
				finish(resolve, value);
				return;
			}
			if (input === "\u0008" || input === "\u007f") {
				value = value.slice(0, -1);
				return;
			}
			if (!input.includes("\u001b")) value += input;
		};

		process.stdout.write(prompt);
		process.stdin.setRawMode(true);
		process.stdin.resume();
		process.stdin.on("data", onData);
	});
}

async function appIsRunning() {
	try {
		const response = await fetch(
			`http://localhost:${process.env.PORT ?? "3001"}/`,
			{ signal: AbortSignal.timeout(1500) },
		);
		return response.status > 0;
	} catch {
		return false;
	}
}

async function main() {
	if (await appIsRunning()) {
		throw new Error("Stop OpenSlop before running password setup.");
	}

	let password = "";
	let confirmation = "";
	let stackStarted = false;
	try {
		const stack = startStack();
		stackStarted = true;
		const apiUrl = stack.env?.API_URL;
		const secretKey = stack.env?.SECRET_KEY;
		if (!apiUrl || !secretKey) {
			throw new Error(
				"OpenSlop Supabase returned incomplete environment data.",
			);
		}

		password = await readHidden("New local password: ");
		confirmation = await readHidden("Confirm local password: ");
		const validationError = validatePasswordInput(password, confirmation);
		if (validationError) throw new Error(validationError);

		const supabase = createClient(apiUrl, secretKey);
		const { data, error: listError } = await supabase.auth.admin.listUsers({
			page: 1,
			perPage: 1000,
		});
		if (listError)
			throw new Error("Could not inspect the local OpenSlop user.");

		const user = data.users.find(
			(candidate) => candidate.email === LOCAL_EMAIL,
		);
		if (!user) throw new Error("The local OpenSlop user was not found.");

		const { error: updateError } = await supabase.auth.admin.updateUserById(
			user.id,
			{ password, email_confirm: true },
		);
		if (updateError) throw new Error("Could not configure the local password.");

		console.log(`Local OpenSlop password configured for ${LOCAL_EMAIL}.`);
	} finally {
		password = "";
		confirmation = "";
		if (stackStarted) stopStack();
	}
}

const isMain =
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	main().catch((error) => {
		console.error(
			error instanceof Error ? error.message : "Password setup failed.",
		);
		process.exitCode = 1;
	});
}
