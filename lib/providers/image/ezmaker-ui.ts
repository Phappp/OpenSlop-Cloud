import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseImageSource } from "@/lib/api/image-source";
import type { BundleFile } from "@/lib/api/asset-bundle";
import {
	IMAGE_MIME_TYPES,
	type ImageFormat,
} from "@/lib/connectors/image/enums";
import type { ImageGenerateParams } from "@/lib/connectors/types";
import type { VendorParams } from "@/lib/connectors/models";
import { AssetBundle } from "@/lib/api/asset-bundle";
import { BaseProvider, type RawResult } from "../base";
import type { ImageProvider } from "../types";

const EZMAKER_URL = "https://ezmaker.ai/image-to-image/#img-img";
const EZMAKER_MODEL = "ezmaker-image-to-image-ui";

type RawEzMakerImage = {
	data: Buffer;
	format: ImageFormat;
	width?: number;
	height?: number;
} & RawResult;

const extensionFor = (mediaType: string): string => {
	if (mediaType === "image/jpeg") return "jpg";
	if (mediaType === "image/webp") return "webp";
	return "png";
};

/** Template references are served by the app, not the object-store bundle. */
const isProjectReference = (url: string): boolean => {
	if (AssetBundle.holds(url)) return true;
	try {
		const pathname = new URL(url).pathname;
		return /^\/last-signal\/[1-4]\.png$/.test(pathname);
	} catch {
		return false;
	}
};

const imageBytes = async (
	source: string,
): Promise<{ data: Buffer; extension: string }> => {
	const parsed = parseImageSource(source);
	if (!parsed)
		throw new Error("EzMaker requires an image URL or image data URI");
	if (parsed.kind === "base64") {
		return {
			data: Buffer.from(parsed.data, "base64"),
			extension: extensionFor(parsed.mediaType),
		};
	}
	if (!isProjectReference(parsed.url)) {
		throw new Error(
			"EzMaker UI may only receive reference images from this project's asset store",
		);
	}
	const response = await fetch(parsed.url);
	if (!response.ok)
		throw new Error(`Could not read reference image (${response.status})`);
	const contentType =
		response.headers.get("content-type")?.split(";")[0] ?? "image/png";
	return {
		data: Buffer.from(await response.arrayBuffer()),
		extension: extensionFor(contentType),
	};
};

const isWide = (params: VendorParams<ImageGenerateParams>): boolean => {
	if (!params.width || !params.height) return true;
	return params.width / params.height >= 1.45;
};

export class EzMakerImage
	extends BaseProvider<VendorParams<ImageGenerateParams>, RawEzMakerImage>
	implements ImageProvider
{
	protected readonly blobConfig = { type: "image", provider: "ezmaker-ui" };

	async validate() {
		try {
			await import("playwright");
			return { ok: true as const };
		} catch {
			return {
				ok: false as const,
				error: "Playwright is not installed for EzMaker UI automation",
			};
		}
	}

	protected toFiles(result: RawEzMakerImage): BundleFile[] {
		return [
			{
				key: "image",
				filename: `output.${result.format}`,
				data: result.data,
				contentType: IMAGE_MIME_TYPES[result.format],
			},
		];
	}

	protected async _generate(
		params: VendorParams<ImageGenerateParams>,
	): Promise<RawEzMakerImage> {
		const sources = [
			...new Set([
				...(params.characterAssets ?? []).flatMap((c) =>
					c.avatarUrl ? [c.avatarUrl] : [],
				),
				...(params.referenceImages ?? []),
			]),
		];
		if (sources.length > 1)
			throw new Error("EzMaker supports only one reference image");
		const source = sources[0];
		if (!source) {
			throw new Error(
				"EzMaker Image-to-Image needs at least one reference image",
			);
		}

		const temporaryDirectory = await mkdtemp(
			path.join(os.tmpdir(), "openslop-ezmaker-ui-"),
		);
		const { data, extension } = await imageBytes(source);
		const sourcePath = path.join(temporaryDirectory, `reference.${extension}`);
		const outputPath = path.join(temporaryDirectory, "output.png");
		await writeFile(sourcePath, data);

		try {
			const { chromium } = await import("playwright");
			const browser = await chromium.launch({
				headless: false,
				channel: process.env.EZMAKER_UI_BROWSER_CHANNEL ?? "msedge",
			});
			try {
				const context = await browser.newContext({ acceptDownloads: true });
				const page = await context.newPage();
				await page.goto(EZMAKER_URL, {
					waitUntil: "domcontentloaded",
					timeout: 60_000,
				});
				// The public page hydrates its upload widget after DOMContentLoaded;
				// wait for that client-side state before assigning the file.
				await page
					.locator('input[type="file"]')
					.first()
					.waitFor({ state: "attached", timeout: 30_000 });
				await page.waitForTimeout(5_000);
				const whatsNew = page.getByRole("button", {
					name: /close what's new dialog/i,
				});
				if (await whatsNew.count()) await whatsNew.first().click();

				await page
					.locator('input[type="file"]')
					.first()
					.setInputFiles(sourcePath);
				// The upload component removes/recreates its file input while it
				// converts the file into a preview. Do not submit until EzMaker
				// reports that the single reference is actually attached.
				await page.waitForFunction(
					() => /Upload Your Photo\s+1\/1/.test(document.body.innerText),
					undefined,
					{ timeout: 30_000 },
				);
				// EzMaker changed the prompt editor from a textarea to a TipTap
				// contenteditable. Keep the textarea fallback for older revisions of
				// the site, but prefer the accessible Prompt textbox when available.
				const prompt = page
					.locator('[contenteditable="true"][aria-label="Prompt"], textarea')
					.first();
				await prompt.waitFor({ state: "visible", timeout: 30_000 });
				await prompt.fill(params.prompt);
				if (isWide(params)) {
					await page.getByRole("button", { name: "16:9", exact: true }).click();
				}
				await page
					.getByRole("button", { name: "Generate", exact: true })
					.click();
				await page
					.locator('img[alt="Generated result"]')
					.last()
					.waitFor({ state: "visible", timeout: 120_000 });

				const downloadButton = page.getByRole("button", {
					name: /download/i,
				});
				if (!(await downloadButton.count())) {
					throw new Error("EzMaker completed without a Download button");
				}
				const download = await Promise.all([
					page.waitForEvent("download", { timeout: 30_000 }),
					downloadButton.last().click(),
				]).then(([result]) => result);
				await download.saveAs(outputPath);
				const output = await readFile(outputPath);
				return {
					data: output,
					format: "png",
					costUsd: 0,
					metadata: {
						provider: "ezmaker-ui",
						model: EZMAKER_MODEL,
						url: EZMAKER_URL,
						referenceCount: params.referenceImages?.length ?? 0,
						referencePolicy: "first-reference-single-edit",
						prompt: params.prompt,
						createdAt: new Date().toISOString(),
					},
				};
			} finally {
				await browser.close();
			}
		} finally {
			await rm(temporaryDirectory, { recursive: true, force: true });
		}
	}
}
