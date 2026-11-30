import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export type CodexExecOptions = {
	cwd: string;
	prompt: string;
};

/** The only Codex capability this worker is allowed to enable. */
export const CODEX_IMAGE_GENERATION_FEATURE = "image_generation";

/** Text turns use the same official JSONL exec boundary without image access. */
export function buildCodexTextExecArgs({
	cwd,
	prompt,
}: CodexExecOptions): string[] {
	return [
		"exec",
		"--json",
		"--skip-git-repo-check",
		"--sandbox",
		"read-only",
		"--cd",
		cwd,
		prompt,
	];
}

export function buildCodexExecArgs({
	cwd,
	prompt,
}: CodexExecOptions): string[] {
	return [
		"exec",
		"--json",
		"--skip-git-repo-check",
		"--sandbox",
		"workspace-write",
		"--cd",
		cwd,
		"--enable",
		CODEX_IMAGE_GENERATION_FEATURE,
		prompt,
	];
}

export type CodexCli = {
	nodePath: string;
	scriptPath: string;
};

const codexScriptForWrapper = (wrapper: string): string =>
	path.join(
		path.dirname(wrapper),
		"node_modules",
		"@openai",
		"codex",
		"bin",
		"codex.js",
	);

const wrapperCandidates = (): string[] => {
	const npmBin = process.env.APPDATA
		? path.join(process.env.APPDATA, "npm")
		: undefined;
	return [
		...(process.env.CODEX_CLI_PATH ? [process.env.CODEX_CLI_PATH] : []),
		...(npmBin
			? [path.join(npmBin, "codex.cmd"), path.join(npmBin, "codex")]
			: []),
	];
};

const findCodexWrapper = (): string => {
	for (const candidate of wrapperCandidates()) {
		if (existsSync(candidate)) return candidate;
	}
	try {
		const command = process.platform === "win32" ? "where.exe" : "which";
		const output = execFileSync(command, ["codex.cmd"], {
			encoding: "utf8",
			windowsHide: true,
		});
		const first = output.split(/\r?\n/).find(Boolean);
		if (first) return first.trim();
	} catch {
		// The caller turns a missing wrapper into a user-visible unavailable state.
	}
	throw new Error("Codex CLI executable was not found");
};

/** Resolve the npm wrapper to Node and its JS entrypoint; never spawn a shell. */
export function resolveCodexCli(): CodexCli {
	const wrapper = findCodexWrapper();
	const scriptPath = codexScriptForWrapper(wrapper);
	if (!existsSync(scriptPath))
		throw new Error("Codex CLI entrypoint was not found beside its wrapper");

	const localNode = path.join(path.dirname(wrapper), "node.exe");
	return {
		nodePath: existsSync(localNode) ? localNode : process.execPath,
		scriptPath,
	};
}

export const codexHome = (): string =>
	process.env.CODEX_HOME || path.join(os.homedir(), ".codex");

/** Keep inherited process state, but do not pass API keys to the local worker. */
export function codexWorkerEnvironment(): NodeJS.ProcessEnv {
	const environment = { ...process.env };
	delete environment.OPENAI_API_KEY;
	return environment;
}
