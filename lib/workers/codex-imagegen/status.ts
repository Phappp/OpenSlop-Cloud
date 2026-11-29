import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { codexWorkerEnvironment, resolveCodexCli } from "./cli";

const execFileAsync = promisify(execFile);

export type CodexStatusInput = {
	version: string;
	login: string;
	features: string;
	error?: string;
};

export type CodexStatus = {
	installed: boolean;
	version: string | null;
	authenticated: boolean;
	imageGeneration: boolean;
	error?: string;
};

const safeError = (error: string): string => {
	if (!error.trim()) return "Codex CLI status could not be read";
	return error
		.replace(/token\s*=[^\s]+/gi, "token=[redacted]")
		.replace(/bearer\s+[^\s]+/gi, "bearer [redacted]")
		.replace(/secret\s*=[^\s]+/gi, "secret=[redacted]")
		.replace(/codex command failed[^\r\n]*/i, "codex command failed");
};

export function parseCodexStatus({
	version,
	login,
	features,
	error,
}: CodexStatusInput): CodexStatus {
	const installed = Boolean(version.trim());
	const parsedVersion = version.match(/codex-cli\s+([^\s]+)/i)?.[1] ?? null;
	const authenticated =
		/logged in using chatgpt|authenticated/i.test(login) &&
		!/not logged|logged out/i.test(login);
	const imageGeneration =
		/\bimage_generation\b[\s\S]*?\b(?:stable|beta|experimental)\b[\s\S]*?\btrue\b/i.test(
			features,
		) || /\bimage_generation\b\s+true\b/i.test(features);

	return {
		installed,
		version: parsedVersion,
		authenticated,
		imageGeneration,
		...(error && { error: safeError(error) }),
	};
}

const readCommand = async (
	nodePath: string,
	scriptPath: string,
	args: string[],
): Promise<string> => {
	try {
		const result = await execFileAsync(nodePath, [scriptPath, ...args], {
			env: codexWorkerEnvironment(),
			shell: false,
			windowsHide: true,
			maxBuffer: 1024 * 1024,
		});
		return `${String(result.stdout ?? "")}\n${String(result.stderr ?? "")}`;
	} catch (cause) {
		// Status commands sometimes write their human-readable state to stderr.
		// Return it only to the parser; it is never sent to the browser.
		if (!cause || typeof cause !== "object") return "";
		const result = cause as { stdout?: unknown; stderr?: unknown };
		return `${String(result.stdout ?? "")}\n${String(result.stderr ?? "")}`;
	}
};

/** Read-only local capability probe; it never invokes image generation. */
export async function readCodexStatus(): Promise<CodexStatus> {
	try {
		const { nodePath, scriptPath } = resolveCodexCli();
		const [version, login, features] = await Promise.all([
			readCommand(nodePath, scriptPath, ["--version"]).catch(() => ""),
			readCommand(nodePath, scriptPath, ["login", "status"]).catch(() => ""),
			readCommand(nodePath, scriptPath, ["features", "list"]).catch(() => ""),
		]);
		return parseCodexStatus({
			version,
			login,
			features,
			...(!version && { error: "codex command failed" }),
		});
	} catch (error) {
		return parseCodexStatus({
			version: "",
			login: "",
			features: "",
			error: error instanceof Error ? error.message : "codex command failed",
		});
	}
}
