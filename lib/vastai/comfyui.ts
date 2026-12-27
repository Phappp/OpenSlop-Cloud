// Undici connect timeouts happen before sending bytes. Reject redirects so
// a timeout at a redirect target cannot replay an already accepted prompt.
async function fetchComfy(url: string | URL, init?: RequestInit) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await fetch(url, { ...init, redirect: "error" });
		} catch (error) {
			const cause = error instanceof Error ? error.cause : undefined;
			if (
				!cause ||
				typeof cause !== "object" ||
				!("code" in cause) ||
				cause.code !== "UND_ERR_CONNECT_TIMEOUT"
			)
				throw error;
			if (attempt >= 3) {
				throw new Error(
					`ComfyUI ${new URL(url).pathname} connection timed out after 3 attempts`,
					{ cause: error },
				);
			}
			await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
		}
	}
}

export type ComfyUiHistoryEntry = {
	status?: { status_str?: string; completed?: boolean; messages?: unknown[] };
	outputs?: Record<
		string,
		{ images?: Array<{ filename: string; subfolder: string; type: string }> }
	>;
	[key: string]: unknown;
};

export type ComfyUiPromptResponse = {
	prompt_id?: string;
	number?: number;
	queue_remaining?: number;
	error?: string;
	node_errors?: Record<string, unknown>;
};

export class ComfyUiError extends Error {
	constructor(
		message: string,
		readonly status?: number,
		readonly details?: unknown,
	) {
		super(message);
		this.name = "ComfyUiError";
	}
}

/**
 * Small transport for ComfyUI's documented HTTP surface. It is deliberately
 * workflow-agnostic: a workflow must be verified for the installed FLUX.2
 * variant before a caller can submit it.
 */
export class ComfyUiClient {
	private readonly baseUrl: string;

	constructor(baseUrl: string) {
		this.baseUrl = baseUrl.replace(/\/$/, "");
	}

	private async request<T>(path: string, init?: RequestInit): Promise<T> {
		const response = await fetchComfy(`${this.baseUrl}${path}`, {
			...init,
			headers: { "content-type": "application/json", ...init?.headers },
		});
		if (!response.ok) {
			const body = await response.text().catch(() => "");
			throw new ComfyUiError(
				`ComfyUI ${path} returned ${response.status}${body ? `: ${body.slice(0, 2_000)}` : ""}`,
				response.status,
				body,
			);
		}
		return (await response.json()) as T;
	}

	async systemStats(): Promise<unknown> {
		return this.request("/system_stats");
	}

	async objectInfo(): Promise<
		Record<
			string,
			{
				input?: {
					required?: Record<string, unknown>;
					optional?: Record<string, unknown>;
				};
			}
		>
	> {
		return this.request("/object_info");
	}

	async queue(): Promise<unknown> {
		return this.request("/queue");
	}

	async history(
		promptId?: string,
	): Promise<Record<string, ComfyUiHistoryEntry>> {
		return this.request<Record<string, ComfyUiHistoryEntry>>(
			promptId ? `/history/${encodeURIComponent(promptId)}` : "/history",
		);
	}

	async uploadImage(
		image: Blob,
		filename: string,
		options: { overwrite?: boolean; type?: "input" | "temp" | "output" } = {},
	): Promise<unknown> {
		const form = new FormData();
		form.append("image", image, filename);
		form.append("overwrite", String(options.overwrite ?? false));
		form.append("type", options.type ?? "input");
		const response = await fetchComfy(`${this.baseUrl}/upload/image`, {
			method: "POST",
			body: form,
		});
		if (!response.ok) {
			throw new ComfyUiError(
				`ComfyUI image upload returned ${response.status}`,
				response.status,
				await response.text().catch(() => ""),
			);
		}
		return response.json();
	}

	async queuePrompt(
		workflow: Record<string, unknown>,
		clientId?: string,
	): Promise<ComfyUiPromptResponse> {
		return this.request<ComfyUiPromptResponse>("/prompt", {
			method: "POST",
			body: JSON.stringify({ prompt: workflow, client_id: clientId }),
		});
	}

	async viewImage(params: {
		filename: string;
		subfolder?: string;
		type?: string;
	}): Promise<ArrayBuffer> {
		const url = new URL(`${this.baseUrl}/view`);
		url.searchParams.set("filename", params.filename);
		url.searchParams.set("subfolder", params.subfolder ?? "");
		url.searchParams.set("type", params.type ?? "output");
		const response = await fetchComfy(url);
		if (!response.ok)
			throw new ComfyUiError(
				`ComfyUI image view returned ${response.status}`,
				response.status,
			);
		return response.arrayBuffer();
	}

	async deleteImage(params: {
		filename: string;
		subfolder?: string;
		type?: string;
	}): Promise<void> {
		await this.request("/delete", {
			method: "POST",
			body: JSON.stringify({
				name: params.filename,
				subfolder: params.subfolder ?? "",
				type: params.type ?? "output",
			}),
		});
	}

	async waitForHistory(
		promptId: string,
		options: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal } = {},
	): Promise<ComfyUiHistoryEntry> {
		const timeoutMs = options.timeoutMs ?? 10 * 60_000;
		const pollMs = options.pollMs ?? 1_000;
		const started = Date.now();
		while (Date.now() - started < timeoutMs) {
			if (options.signal?.aborted)
				throw new DOMException("Aborted", "AbortError");
			const history = await this.history(promptId);
			const entry = history[promptId];
			if (entry?.status?.completed || entry?.outputs) return entry;
			await new Promise((resolve, reject) => {
				const timer = setTimeout(resolve, pollMs);
				options.signal?.addEventListener(
					"abort",
					() => {
						clearTimeout(timer);
						reject(new DOMException("Aborted", "AbortError"));
					},
					{ once: true },
				);
			});
		}
		throw new ComfyUiError(`ComfyUI prompt ${promptId} timed out`);
	}
}
