import { readFile } from "node:fs/promises";
import path from "node:path";

const usage =
	"Usage: node scripts/install-moss-model.mjs --target <absolute-model-dir>";
const targetIndex = process.argv.indexOf("--target");
if (targetIndex < 0 || !process.argv[targetIndex + 1]) {
	console.error(usage);
	process.exit(2);
}

const target = path.resolve(process.argv[targetIndex + 1]);
if (!path.isAbsolute(process.argv[targetIndex + 1])) {
	console.error("--target must be an absolute private directory");
	process.exit(2);
}

const manifest = JSON.parse(
	await readFile(
		new URL("./moss-model-manifest.json", import.meta.url),
		"utf8",
	),
);
console.error(
	"MOSS model installation is an explicit offline-approved operation. This contract refuses to download during a web request.",
);
console.error(
	JSON.stringify({
		target,
		ttsRevision: manifest.ttsRevision,
		codecRevision: manifest.codecRevision,
	}),
);
console.error(
	"Use the pinned ARM64 installer workflow or an owner-reviewed downloader to populate this directory atomically.",
);
process.exit(1);
