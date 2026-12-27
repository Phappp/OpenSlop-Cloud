import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type OmniVoiceStatus = {
	enabled: boolean;
	ready: boolean;
	installed: boolean;
	torchInstalled: boolean;
	device: string;
	model: string;
	error?: string;
};

const pythonExecutable = () => {
	if (process.env.OPENSLOP_OMNIVOICE_PYTHON?.trim())
		return process.env.OPENSLOP_OMNIVOICE_PYTHON;
	const local = path.join(
		process.cwd(),
		".venv-omnivoice",
		process.platform === "win32" ? "Scripts" : "bin",
		process.platform === "win32" ? "python.exe" : "python",
	);
	return existsSync(local) ? local : "python";
};

const configuredDevice = () =>
	process.env.OPENSLOP_OMNIVOICE_DEVICE?.trim() || "cpu";

const configuredModel = () =>
	process.env.OPENSLOP_OMNIVOICE_MODEL?.trim() || "k2-fsa/OmniVoice";

/** Probe the local Python environment without downloading a model. */
export async function readOmniVoiceStatus(): Promise<OmniVoiceStatus> {
	const enabled = process.env.OPENSLOP_OMNIVOICE_ENABLED !== "0";
	const device = configuredDevice();
	const model = configuredModel();
	if (!enabled) {
		return {
			enabled: false,
			ready: false,
			installed: false,
			torchInstalled: false,
			device,
			model,
			error: "OmniVoice is disabled with OPENSLOP_OMNIVOICE_ENABLED=0",
		};
	}

	try {
		const probe = [
			"import importlib.util",
			"import sys",
			"torch_spec = importlib.util.find_spec('torch')",
			"omni_spec = importlib.util.find_spec('omnivoice')",
			"if torch_spec is None:",
			"    raise RuntimeError('PyTorch is not installed')",
			"if omni_spec is None:",
			"    raise RuntimeError('omnivoice package is not installed')",
			"import torch",
			"device = sys.argv[1]",
			"if device.startswith('cuda') and not torch.cuda.is_available():",
			"    raise RuntimeError('CUDA is unavailable for the selected device')",
		].join("\n");
		await execFileAsync(pythonExecutable(), ["-c", probe, device], {
			timeout: 15_000,
			windowsHide: true,
			maxBuffer: 4_096,
		});
		return {
			enabled: true,
			ready: true,
			installed: true,
			torchInstalled: true,
			device,
			model,
		};
	} catch (cause) {
		return {
			enabled: true,
			ready: false,
			installed: false,
			torchInstalled: false,
			device,
			model,
			error:
				cause instanceof Error
					? cause.message.replace(/^Command failed:[\s\S]*?\r?\n?/, "").trim()
					: "PyTorch/OmniVoice could not be loaded",
		};
	}
}
