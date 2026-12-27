import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { handoffGeneratedImage } from "../handoff";

const temporaryDirectories: string[] = [];

const canonicalPath = (candidate: string): string => {
	if (existsSync(candidate)) return realpathSync.native(candidate);
	const parent = realpathSync.native(path.dirname(candidate));
	return path.join(parent, path.basename(candidate));
};

const makeWorkspace = async () => {
	const directory = await mkdtemp(
		path.join(tmpdir(), "openslop-codex-handoff-"),
	);
	temporaryDirectories.push(directory);
	const sourceRoot = path.join(directory, "generated_images");
	const threadId = "thread-1";
	const threadDirectory = path.join(sourceRoot, threadId);
	const destination = path.join(directory, "handoff", "output.png");
	await mkdir(threadDirectory, { recursive: true });
	return { directory, sourceRoot, threadId, threadDirectory, destination };
};

const png = () =>
	sharp({
		create: { width: 8, height: 6, channels: 3, background: "#88aacc" },
	})
		.png()
		.toBuffer();

afterEach(async () => {
	await Promise.all(
		temporaryDirectories
			.splice(0)
			.map((directory) => rm(directory, { recursive: true, force: true })),
	);
});

describe("handoffGeneratedImage", () => {
	it("validates, copies, and hashes one decoded PNG without overwriting", async () => {
		const workspace = await makeWorkspace();
		const source = path.join(workspace.threadDirectory, "exec-output.png");
		const bytes = await png();
		await writeFile(source, bytes);

		const result = await handoffGeneratedImage({
			sourceRoot: workspace.sourceRoot,
			threadId: workspace.threadId,
			destination: workspace.destination,
		});

		expect(canonicalPath(result.sourcePath)).toBe(canonicalPath(source));
		expect(result.bytes).toBe(bytes.byteLength);
		expect(result.width).toBe(8);
		expect(result.height).toBe(6);
		expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(await readFile(workspace.destination)).toEqual(bytes);
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: workspace.destination,
			}),
		).rejects.toThrow("already exists");
	});

	it("rejects path traversal, symlink escape, and multiple outputs", async () => {
		const workspace = await makeWorkspace();
		const outside = path.join(workspace.directory, "outside.png");
		await writeFile(outside, await png());
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: "../outside",
				destination: workspace.destination,
			}),
		).rejects.toThrow("within the generated image workspace");

		try {
			await symlink(
				outside,
				path.join(workspace.threadDirectory, "escaped.png"),
			);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "EPERM") return;
			throw error;
		}
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: workspace.destination,
			}),
		).rejects.toThrow("within the generated image workspace");

		await writeFile(
			path.join(workspace.threadDirectory, "real.png"),
			await png(),
		);
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: path.join(workspace.directory, "other.png"),
			}),
		).rejects.toThrow("exactly one");
	});

	it("rejects invalid, empty, oversized, and undecodable outputs", async () => {
		const workspace = await makeWorkspace();
		const source = path.join(workspace.threadDirectory, "bad.png");
		await writeFile(source, Buffer.from("not an image"));
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: workspace.destination,
			}),
		).rejects.toThrow("PNG, JPEG, or WebP");

		await writeFile(source, Buffer.alloc(0));
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: workspace.destination,
			}),
		).rejects.toThrow("empty");

		await writeFile(source, await png());
		await expect(
			handoffGeneratedImage({
				sourceRoot: workspace.sourceRoot,
				threadId: workspace.threadId,
				destination: workspace.destination,
				maxBytes: 1,
			}),
		).rejects.toThrow("exceeds the 1-byte limit");
	});
});
