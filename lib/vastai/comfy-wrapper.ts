import { ComfyUiError } from "./comfyui";
import { ComfyUiClient } from "./comfyui";

export type ComfyWrapperOutput = {
	filename: string;
	local_path?: string;
	subfolder?: string;
	type?: string;
	node_id?: string;
	output_type?: string;
	url?: string;
	[key: string]: unknown;
};

export type ComfyWrapperResult = {
	id: string;
	status: string;
	message?: string;
	output?: ComfyWrapperOutput[];
	timings?: Record<string, number>;
	comfyui_response?: unknown;
	[key: string]: unknown;
};

export class ComfyWrapperClient {
	private readonly baseUrl: string;
	private readonly directComfy: boolean;

	constructor(
		baseUrl = process.env.VASTAI_COMFYUI_WRAPPER_URL,
		options: { directComfy?: boolean } = {},
	) {
		const directBaseUrl = process.env.VASTAI_COMFYUI_BASE_URL?.trim();
		this.directComfy =
			options.directComfy ?? (!baseUrl?.trim() && Boolean(directBaseUrl));
		const resolvedBaseUrl = baseUrl?.trim() || directBaseUrl;
		if (!resolvedBaseUrl) {
			throw new Error(
				"VASTAI_COMFYUI_WRAPPER_URL or VASTAI_COMFYUI_BASE_URL is not configured; cloud generation is disabled.",
			);
		}
		this.baseUrl = resolvedBaseUrl.replace(/\/$/, "");
	}

	private async request<T>(path: string, init?: RequestInit): Promise<T> {
		const response = await fetch(`${this.baseUrl}${path}`, {
			...init,
			headers: { "content-type": "application/json", ...init?.headers },
		});
		if (!response.ok) {
			const body = await response.text().catch(() => "");
			throw new ComfyUiError(
				`ComfyUI wrapper ${path} returned ${response.status}`,
				response.status,
				body,
			);
		}
		return (await response.json()) as T;
	}

	async health(): Promise<unknown> {
		if (this.directComfy) return new ComfyUiClient(this.baseUrl).systemStats();
		return this.request("/health");
	}

	async generateSync(
		workflow: Record<string, unknown>,
		options: { requestId?: string; returnOutputsAsBase64?: boolean } = {},
	): Promise<ComfyWrapperResult> {
		if (this.directComfy) {
			const comfy = new ComfyUiClient(this.baseUrl);
			const queued = await comfy.queuePrompt(workflow, options.requestId);
			if (queued.error || !queued.prompt_id)
				throw new ComfyUiError(
					`ComfyUI rejected the workflow${queued.error ? `: ${queued.error}` : ""}`,
					400,
					{
						request: { prompt: workflow, client_id: options.requestId },
						response: queued,
					},
				);
			const history = await comfy.waitForHistory(queued.prompt_id);
			const output = Object.values(history.outputs ?? {}).flatMap((entry) =>
				(entry.images ?? []).map((image) => ({
					filename: image.filename,
					subfolder: image.subfolder,
					type: image.type,
				})),
			);
			return {
				id: queued.prompt_id,
				status: history.status?.status_str ?? "completed",
				output,
				comfyui_response: history,
			};
		}
		return this.request<ComfyWrapperResult>("/generate/sync", {
			method: "POST",
			body: JSON.stringify({
				input: {
					workflow_json: workflow,
					request_id: options.requestId,
					return_outputs_as_base64: options.returnOutputsAsBase64 ?? false,
				},
			}),
		});
	}
}
