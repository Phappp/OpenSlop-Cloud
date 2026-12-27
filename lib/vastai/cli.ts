import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { VASTAI_POLICY } from "./policy";
import type { VastAiInstance, VastAiOffer, VastAiUser } from "./types";

const execFileAsync = promisify(execFile);
const COMMAND = process.platform === "win32" ? "vastai.exe" : "vastai";
const SCP_COMMAND = process.platform === "win32" ? "scp.exe" : "scp";
const SSH_COMMAND = process.platform === "win32" ? "ssh.exe" : "ssh";
const MAX_BUFFER = 8 * 1024 * 1024;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class VastAiCliError extends Error {
	constructor(
		message: string,
		readonly details?: unknown,
	) {
		super(message);
		this.name = "VastAiCliError";
	}
}

/**
 * Thin, JSON-only wrapper around the official Vast.ai CLI.
 *
 * The CLI reads the local credential created by `vastai set api-key`; no key is
 * embedded in the app, source tree, or request logs. Mutating commands are
 * called only by the worker manager after policy, budget, and rental-mode
 * gates have passed.
 */
export class VastAiCli {
	private async runCommand(
		args: string[],
		timeout = 30_000,
	): Promise<{ stdout: string; stderr: string }> {
		try {
			return await execFileAsync(COMMAND, args, {
				timeout,
				windowsHide: true,
				maxBuffer: MAX_BUFFER,
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new VastAiCliError(`Vast.ai CLI failed: ${message}`);
		}
	}

	private async run<T>(args: string[], timeout = 30_000): Promise<T> {
		try {
			const { stdout, stderr } = await this.runCommand(
				[...args, "--raw"],
				timeout,
			);
			const output = stdout.trim();
			if (!output)
				throw new VastAiCliError(stderr.trim() || "Empty Vast.ai response");
			return JSON.parse(output) as T;
		} catch (error) {
			if (error instanceof VastAiCliError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new VastAiCliError(`Vast.ai CLI failed: ${message}`);
		}
	}

	async showUser(): Promise<VastAiUser> {
		return this.run<VastAiUser>(["show", "user"]);
	}

	async showInstances(): Promise<VastAiInstance[]> {
		const result = await this.run<unknown>(["show", "instances"]);
		if (Array.isArray(result)) return result as VastAiInstance[];
		if (result && typeof result === "object") {
			const instances = (result as { instances?: unknown }).instances;
			if (Array.isArray(instances)) return instances as VastAiInstance[];
		}
		throw new VastAiCliError("Cannot verify Vast.ai instance inventory");
	}

	async showVolumes(): Promise<unknown[]> {
		const result = await this.run<unknown>(["show", "volumes"]);
		return Array.isArray(result) ? result : [];
	}

	async showInstance(id: number): Promise<VastAiInstance | null> {
		try {
			const result = await this.run<unknown>(["show", "instance", String(id)]);
			return result && typeof result === "object"
				? (result as VastAiInstance)
				: null;
		} catch (error) {
			if (
				error instanceof VastAiCliError &&
				/not found|404/i.test(error.message)
			)
				return null;
			throw error;
		}
	}

	async searchOffers(
		query: string,
		diskGb: number = VASTAI_POLICY.diskGb,
	): Promise<VastAiOffer[]> {
		// The CLI prices just 5 GiB by default. Quote the disk actually rented.
		const result = await this.run<unknown>([
			"search",
			"offers",
			query,
			"--storage",
			String(diskGb),
		]);
		if (Array.isArray(result)) return result as VastAiOffer[];
		if (result && typeof result === "object") {
			const offers = (result as { offers?: unknown }).offers;
			if (Array.isArray(offers)) return offers as VastAiOffer[];
		}
		return [];
	}

	/** Mutating lifecycle calls are only used by a confirmation-gated route. */
	async createInstance(options: {
		offerId: number;
		image: string;
		diskGb: number;
		label: string;
		direct?: boolean;
		cancelUnavailable?: boolean;
	}): Promise<unknown> {
		const args = [
			"create",
			"instance",
			String(options.offerId),
			"--image",
			options.image,
			"--disk",
			String(options.diskGb),
			"--label",
			options.label,
		];
		if (options.direct) args.push("--direct");
		args.push("--ssh");
		// The pinned `vastai/comfy:v0.50.0-cuda-13.2-py312` image serves
		// ComfyUI on 18188. Keep 8188 published for compatibility with older
		// workers, while worker-manager prefers the 18188 mapping.
		args.push("--env", "-p 18188:18188 -p 8188:8188");
		if (options.cancelUnavailable) args.push("--cancel-unavail");
		return this.run(args);
	}

	async startInstance(id: number): Promise<unknown> {
		return this.run(["start", "instance", String(id)]);
	}

	async stopInstance(id: number): Promise<unknown> {
		return this.run(["stop", "instance", String(id)]);
	}

	async destroyInstance(id: number): Promise<unknown> {
		const { stdout } = await this.runCommand([
			"destroy",
			"instance",
			String(id),
			"-y",
			"--raw",
		]);
		// The CLI can exit successfully with empty stdout. Verify via inventory.
		for (let attempt = 0; attempt < 4; attempt++) {
			if (attempt) await sleep(2000);
			const inventory = await this.run<unknown>(["show", "instances"]);
			if (
				Array.isArray(inventory) &&
				inventory.every((row) => Number.isSafeInteger(row?.id) && row.id !== id)
			)
				return { destroyed: id, response: stdout.trim() };
		}
		throw new VastAiCliError(`Cannot confirm removal of instance ${id}`);
	}

	/** Uploads local bootstrap files to a temporary worker. */
	async copyToInstance(
		id: number,
		localPath: string,
		remotePath: string,
		timeout = 5 * 60_000,
	): Promise<void> {
		if (process.platform === "win32") {
			const instance = (await this.showInstances()).find(
				(candidate) => candidate.id === id,
			);
			if (!instance)
				throw new VastAiCliError(
					`Vast.ai instance ${id} was not found while uploading ${localPath}`,
				);
			const mappedSshPort = instance.ports?.["22/tcp"];
			const hostPort =
				Array.isArray(mappedSshPort) &&
				mappedSshPort[0] &&
				typeof mappedSshPort[0] === "object"
					? Number((mappedSshPort[0] as { HostPort?: unknown }).HostPort)
					: NaN;
			const configuredSshPort =
				typeof instance.ssh_port === "number"
					? instance.ssh_port
					: Number(instance.ssh_port);
			const port =
				Number.isInteger(hostPort) && hostPort > 0
					? hostPort
					: configuredSshPort;
			const host = instance.public_ipaddr ?? instance.ssh_host;
			if (!host || !Number.isInteger(port) || port <= 0)
				throw new VastAiCliError(
					`Vast.ai instance ${id} has no usable SSH endpoint for upload`,
				);
			const remoteDirectory = remotePath.slice(0, remotePath.lastIndexOf("/"));
			const configuredKey = process.env.VASTAI_SSH_PRIVATE_KEY;
			const defaultKey = path.join(os.homedir(), ".ssh", "id_ed25519");
			const identity =
				configuredKey || (existsSync(defaultKey) ? defaultKey : null);
			const sshArgs = [
				"-o",
				"StrictHostKeyChecking=no",
				"-o",
				"UserKnownHostsFile=NUL",
				"-o",
				"ConnectTimeout=20",
				"-o",
				"ServerAliveInterval=10",
				"-o",
				"ServerAliveCountMax=2",
			];
			const sshAttemptTimeout = Math.min(timeout, 30_000);
			if (identity) sshArgs.push("-i", identity);
			let lastError: unknown;
			for (let attempt = 0; attempt < 5; attempt += 1) {
				try {
					if (remoteDirectory) {
						await execFileAsync(
							SSH_COMMAND,
							[
								...sshArgs,
								"-p",
								String(port),
								`root@${host}`,
								"mkdir",
								"-p",
								remoteDirectory,
							],
							{
								timeout: sshAttemptTimeout,
								windowsHide: true,
								maxBuffer: MAX_BUFFER,
							},
						);
					}
					const args = [...sshArgs];
					args.push(
						"-P",
						String(port),
						localPath,
						`root@${host}:${remotePath}`,
					);
					await execFileAsync(SCP_COMMAND, args, {
						timeout: sshAttemptTimeout,
						windowsHide: true,
						maxBuffer: MAX_BUFFER,
					});
					return;
				} catch (error) {
					lastError = error;
					if (attempt < 4) await sleep(2_000);
				}
			}
			const message =
				lastError instanceof Error ? lastError.message : String(lastError);
			throw new VastAiCliError(
				`Vast.ai SCP upload failed after 5 attempts: ${message}`,
			);
		}
		await this.runCommand(
			["copy", `local:${localPath}`, `${id}:${remotePath}`],
			timeout,
		);
	}

	/** Runs an application-owned shell command over SSH. Vast's constrained
	 * `execute` command does not support bootstrap commands such as mkdir/cp. */
	async executeShell(
		id: number,
		command: string,
		timeout = 5 * 60_000,
	): Promise<string> {
		const instance = (await this.showInstances()).find(
			(candidate) => candidate.id === id,
		);
		if (!instance)
			throw new VastAiCliError(
				`Vast.ai instance ${id} was not found while executing a shell command`,
			);
		const mappedSshPort = instance.ports?.["22/tcp"];
		const hostPort =
			Array.isArray(mappedSshPort) &&
			mappedSshPort[0] &&
			typeof mappedSshPort[0] === "object"
				? Number((mappedSshPort[0] as { HostPort?: unknown }).HostPort)
				: NaN;
		const configuredSshPort =
			typeof instance.ssh_port === "number"
				? instance.ssh_port
				: Number(instance.ssh_port);
		const port =
			Number.isInteger(hostPort) && hostPort > 0 ? hostPort : configuredSshPort;
		const host = instance.public_ipaddr ?? instance.ssh_host;
		if (!host || !Number.isInteger(port) || port <= 0)
			throw new VastAiCliError(
				`Vast.ai instance ${id} has no usable SSH endpoint`,
			);
		const configuredKey = process.env.VASTAI_SSH_PRIVATE_KEY;
		const defaultKey = path.join(os.homedir(), ".ssh", "id_ed25519");
		const identity =
			configuredKey || (existsSync(defaultKey) ? defaultKey : null);
		const args = [
			"-o",
			"StrictHostKeyChecking=no",
			"-o",
			"UserKnownHostsFile=NUL",
			"-o",
			"ConnectTimeout=20",
			// Retry only the connection, never replay a remote command.
			"-o",
			"ConnectionAttempts=2",
			"-o",
			"ServerAliveInterval=10",
			"-o",
			"ServerAliveCountMax=2",
		];
		if (identity) args.push("-i", identity);
		args.push("-p", String(port), `root@${host}`, command);
		try {
			const result = await execFileAsync(SSH_COMMAND, args, {
				timeout,
				windowsHide: true,
				maxBuffer: MAX_BUFFER,
			});
			return `${result.stdout}${result.stderr}`.trim();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new VastAiCliError(`Vast.ai SSH command failed: ${message}`);
		}
	}

	/** Executes one bounded, application-owned bootstrap/cleanup command. */
	async execute(
		id: number,
		command: string,
		timeout = 5 * 60_000,
	): Promise<string> {
		const { stdout, stderr } = await this.runCommand(
			["execute", String(id), command],
			timeout,
		);
		return `${stdout}${stderr}`.trim();
	}
}
