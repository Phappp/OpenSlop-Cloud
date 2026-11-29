import { upload } from "@vercel/blob/client";
import { apiJson } from "@/lib/clients/http";
import {
	loadRuntimeConfig,
	runtimeObjectUrl,
	type RuntimeConfig,
} from "@/lib/runtime-config";
import { createClient } from "@/lib/supabase/client";
import {
	LocalUploadGrant,
	uploadPathname,
	type UploadKind,
} from "./upload-files";

// Vercel Blob recommends multipart above this size
const MULTIPART_MIN_BYTES = 100 * 1024 * 1024;

type Uploader = (
	kind: UploadKind,
	pathname: string,
	file: File,
) => Promise<string>;

export const uploadFile = async (
	kind: UploadKind,
	file: File,
): Promise<string> => {
	const config = await loadRuntimeConfig();
	const pathname = uploadPathname(file.name);
	return config.localMode
		? uploadLocally(kind, pathname, file, config)
		: uploadToBlob(kind, pathname, file);
};

const uploadToBlob: Uploader = async (kind, pathname, file) => {
	const { url } = await upload(pathname, file, {
		access: "public",
		handleUploadUrl: `/api/upload/${kind}`,
		contentType: file.type,
		multipart: file.size > MULTIPART_MIN_BYTES,
	});
	return url;
};

const uploadLocally = async (
	kind: UploadKind,
	pathname: string,
	file: File,
	config: RuntimeConfig,
): Promise<string> => {
	const { token } = await apiJson(`/api/upload/${kind}`, LocalUploadGrant, {
		method: "POST",
		body: { pathname },
	});
	const supabase = await createClient();
	const { error } = await supabase.storage
		.from(config.localBucket)
		.uploadToSignedUrl(pathname, token, file, { contentType: file.type });
	if (error) throw error;
	return runtimeObjectUrl(config, pathname);
};
