import { requiredEnv } from "./env";
import { readRuntimeEnv } from "./runtime-env";

/** Set by `npm run local`: the hosted queue, blob store and Lambda give way to in-process and local Supabase stand-ins. */
export const isLocalMode = () =>
	(readRuntimeEnv(
		"OPENSLOP_RUNTIME_LOCAL_MODE",
		"NEXT_PUBLIC_OPENSLOP_LOCAL",
	) ?? "") === "1";

export const localBucket = () =>
	requiredEnv(
		"OPENSLOP_RUNTIME_LOCAL_BUCKET",
		readRuntimeEnv("OPENSLOP_RUNTIME_LOCAL_BUCKET", "NEXT_PUBLIC_LOCAL_BUCKET"),
	);

export const blobBaseUrl = () =>
	requiredEnv(
		"OPENSLOP_RUNTIME_BLOB_URL",
		readRuntimeEnv("OPENSLOP_RUNTIME_BLOB_URL", "NEXT_PUBLIC_BLOB_URL"),
	);

export const localObjectUrl = (pathname: string) =>
	`${blobBaseUrl()}/${pathname}`;
