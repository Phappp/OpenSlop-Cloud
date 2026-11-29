import { z } from "zod";

const publicUrl = z
	.string()
	.url()
	.refine((value) => {
		const url = new URL(value);
		return (
			(url.protocol === "http:" || url.protocol === "https:") &&
			url.username === "" &&
			url.password === "" &&
			url.hash === ""
		);
	}, "Only credential-free HTTP(S) URLs are allowed");

/** The complete browser-visible runtime contract. Keep this object allowlisted. */
export const RuntimeConfigSchema = z
	.object({
		supabaseUrl: publicUrl,
		supabaseAnonKey: z.string().min(1),
		blobBaseUrl: publicUrl,
		localBucket: z.string().min(1).max(128),
		localMode: z.boolean(),
	})
	.strict();

export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;

const unavailable = () => new Error("Runtime configuration unavailable");
const invalid = () => new Error("Runtime configuration is invalid");

async function requestRuntimeConfig(): Promise<RuntimeConfig> {
	let response: Response;
	try {
		response = await fetch("/api/runtime-config", {
			credentials: "same-origin",
			headers: { accept: "application/json" },
			cache: "no-store",
		});
	} catch {
		throw unavailable();
	}

	if (!response.ok) throw unavailable();

	let body: unknown;
	try {
		body = await response.json();
	} catch {
		throw invalid();
	}

	const parsed = RuntimeConfigSchema.safeParse(body);
	if (!parsed.success) throw invalid();
	return parsed.data;
}

let runtimeConfigPromise: Promise<RuntimeConfig> | undefined;

/** Load and cache one validated same-origin runtime document per browser session. */
export function loadRuntimeConfig(): Promise<RuntimeConfig> {
	if (!runtimeConfigPromise) {
		runtimeConfigPromise = requestRuntimeConfig().catch((error: unknown) => {
			runtimeConfigPromise = undefined;
			if (
				error instanceof Error &&
				(error.message === "Runtime configuration unavailable" ||
					error.message === "Runtime configuration is invalid")
			) {
				throw error;
			}
			throw unavailable();
		});
	}
	return runtimeConfigPromise;
}

/** Join a validated public object-store base URL to a storage pathname. */
export function runtimeObjectUrl(
	config: Pick<RuntimeConfig, "blobBaseUrl">,
	pathname: string,
): string {
	return `${config.blobBaseUrl.replace(/\/+$/, "")}/${pathname.replace(/^\/+/, "")}`;
}
