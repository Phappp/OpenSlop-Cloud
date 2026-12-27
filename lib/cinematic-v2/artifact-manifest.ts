import { createHash } from "node:crypto";
import { mkdir, open, rename, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AssetManifestSchema, type AssetManifest } from "./contracts";

export async function sha256File(
	filePath: string,
): Promise<{ sha256: string; size: number }> {
	const file = await open(filePath, "r");
	try {
		const hash = createHash("sha256");
		for await (const chunk of file.readableWebStream() as AsyncIterable<Uint8Array>)
			hash.update(chunk);
		const fileStat = await stat(filePath);
		return { sha256: hash.digest("hex"), size: fileStat.size };
	} finally {
		await file.close();
	}
}

export async function writeV2JsonAtomic(
	filePath: string,
	value: unknown,
): Promise<void> {
	const directory = path.dirname(filePath);
	await mkdir(directory, { recursive: true });
	const temporaryPath = path.join(
		directory,
		`.${path.basename(filePath)}.${randomUUID()}.partial`,
	);
	const handle = await open(temporaryPath, "wx");
	try {
		await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8");
		await handle.sync();
	} finally {
		await handle.close();
	}
	await rename(temporaryPath, filePath);
}

export async function writeV2Manifest(
	filePath: string,
	manifest: AssetManifest,
): Promise<void> {
	await writeV2JsonAtomic(filePath, AssetManifestSchema.parse(manifest));
}
