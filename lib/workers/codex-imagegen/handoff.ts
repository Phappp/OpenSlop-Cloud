import {
	copyFile,
	mkdir,
	readFile,
	readdir,
	realpath,
	stat,
} from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp, { type Metadata } from "sharp";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export type ImageHandoffOptions = {
	sourceRoot: string;
	threadId: string;
	destination: string;
	reportedPath?: string;
	maxBytes?: number;
};

export type ImageHandoff = {
	sourcePath: string;
	destination: string;
	bytes: number;
	width: number;
	height: number;
	format: "png" | "jpeg" | "webp";
	sha256: string;
};

const isWithin = (root: string, candidate: string): boolean => {
	const relative = path.relative(root, candidate);
	return (
		relative === "" ||
		(relative !== ".." &&
			!relative.startsWith(`..${path.sep}`) &&
			!path.isAbsolute(relative))
	);
};

const isImageName = (name: string): boolean =>
	IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());

const signatureFor = (bytes: Buffer): ImageHandoff["format"] | null => {
	if (bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE))
		return "png";
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
		return "jpeg";
	if (
		bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
		bytes.subarray(8, 12).toString("ascii") === "WEBP"
	)
		return "webp";
	return null;
};

const safeRealpath = async (
	candidate: string,
	root: string,
): Promise<string> => {
	const resolved = path.resolve(candidate);
	if (!isWithin(root, resolved))
		throw new Error(
			"Generated image path must stay within the generated image workspace",
		);
	const canonical = await realpath(resolved);
	if (!isWithin(root, canonical))
		throw new Error(
			"Generated image path must stay within the generated image workspace",
		);
	return canonical;
};

const discoverImage = async (
	threadDirectory: string,
	reportedPath?: string,
): Promise<string> => {
	const entries = await readdir(threadDirectory, { withFileTypes: true });
	const candidates = entries
		.filter((entry) => isImageName(entry.name))
		.map((entry) => path.join(threadDirectory, entry.name));
	if (candidates.length !== 1)
		throw new Error("Codex worker must produce exactly one image output");
	if (!reportedPath) return candidates[0];
	const reported = path.resolve(reportedPath);
	if (reported !== path.resolve(candidates[0]))
		throw new Error(
			"Codex reported output does not match the single discovered image",
		);
	return reported;
};

export async function handoffGeneratedImage({
	sourceRoot,
	threadId,
	destination,
	reportedPath,
	maxBytes = MAX_IMAGE_BYTES,
}: ImageHandoffOptions): Promise<ImageHandoff> {
	const canonicalRoot = await realpath(path.resolve(sourceRoot));
	const threadPath = path.resolve(canonicalRoot, threadId);
	if (!isWithin(canonicalRoot, threadPath))
		throw new Error(
			"Generated image path must stay within the generated image workspace",
		);
	const canonicalThread = await safeRealpath(threadPath, canonicalRoot);
	const source = await safeRealpath(
		await discoverImage(canonicalThread, reportedPath),
		canonicalThread,
	);
	const information = await stat(source);
	if (information.size === 0) throw new Error("Generated image is empty");
	if (information.size > maxBytes)
		throw new Error(`Generated image exceeds the ${maxBytes}-byte limit`);

	const bytes = await readImageBytes(source);
	const format = signatureFor(bytes);
	if (!format) throw new Error("Generated image is not PNG, JPEG, or WebP");
	let metadata: Metadata;
	try {
		metadata = await sharp(bytes).metadata();
	} catch (error) {
		throw new Error("Generated image could not be decoded", { cause: error });
	}
	if (!metadata.width || !metadata.height)
		throw new Error("Generated image has no dimensions");

	await mkdir(path.dirname(destination), { recursive: true });
	await copyFile(source, destination, fsConstants.COPYFILE_EXCL);
	const destinationBytes = await readImageBytes(destination);
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	if (!destinationBytes.equals(bytes))
		throw new Error("Generated image handoff checksum mismatch");

	return {
		sourcePath: source,
		destination,
		bytes: bytes.byteLength,
		width: metadata.width,
		height: metadata.height,
		format,
		sha256,
	};
}

const readImageBytes = (file: string): Promise<Buffer> => readFile(file);
