import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const REQUESTED_LANGUAGES = Object.freeze([
	"Polish",
	"English",
	"German",
	"Dutch",
	"Swedish",
	"Norwegian",
	"Danish",
	"Spanish",
	"Vietnamese",
]);

const model = (definition) => Object.freeze(definition);

export const MODEL_MATRIX = Object.freeze([
	model({
		id: "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
		name: "MOSS-TTS-Nano-100M-ONNX",
		codeLicense: "Apache-2.0",
		weightLicense: "Apache-2.0",
		licenseStatus: "APPROVED",
		commercialEligible: true,
		sourceUrl: "https://github.com/OpenMOSS/MOSS-TTS-Nano",
		modelCardUrl:
			"https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
		downloadSource: "Official Hugging Face model tree at the pinned revision",
		attribution: "Retain the Apache-2.0 notices and official MOSS attribution",
		referenceAudioPolicy:
			"No real-person reference audio; cloning requires separately licensed audio",
		revision: "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
		repositoryBytes: 672_627_411,
		requiredArtifactBytes: 763_206_246,
		artifactRepositories: Object.freeze([
			Object.freeze({
				id: "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
				revision: "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
				repositoryBytes: 672_627_411,
			}),
			Object.freeze({
				id: "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
				revision: "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
				repositoryBytes: 90_578_835,
			}),
		]),
		requestedLanguagesSupported: Object.freeze([
			"Polish",
			"English",
			"German",
			"Swedish",
			"Danish",
			"Spanish",
		]),
		requestedLanguagesMissing: Object.freeze([
			"Dutch",
			"Norwegian",
			"Vietnamese",
		]),
		voiceMode: "Built-in Junhao voice; cloning requires licensed prompt audio",
		runtime: Object.freeze({
			status: "BLOCKED",
			blockReason: [
				"The official ONNX path pins torch==2.7.0 and torchaudio==2.7.0, which have no standard ARM64 PyPI wheels on the selected runner.",
				"The official ONNX Runtime Python ARM64 wheel is not available from the standard PyPI path; building a native runtime is outside this bounded POC.",
			],
			dependencies: Object.freeze([
				"torch==2.7.0",
				"torchaudio==2.7.0",
				"onnxruntime>=1.20.0",
			]),
		}),
	}),
	model({
		id: "ResembleAI/chatterbox",
		name: "Chatterbox Multilingual V3",
		codeLicense: "MIT",
		weightLicense: "MIT",
		licenseStatus: "APPROVED",
		commercialEligible: true,
		sourceUrl: "https://github.com/resemble-ai/chatterbox",
		modelCardUrl: "https://huggingface.co/ResembleAI/chatterbox",
		downloadSource: "Official Hugging Face model tree at the pinned revision",
		attribution: "Retain the MIT notice and official Resemble AI attribution",
		referenceAudioPolicy:
			"No real-person reference audio; cloning requires an authorized sample",
		revision: "5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18",
		repositoryBytes: 13_866_212_931,
		requiredArtifactBytes: 3_208_951_924,
		requiredArtifacts: Object.freeze([
			Object.freeze({ path: "ve.pt", size: 5_698_626 }),
			Object.freeze({ path: "t3_mtl23ls_v3.safetensors", size: 2_143_989_928 }),
			Object.freeze({ path: "s3gen.pt", size: 1_057_165_844 }),
			Object.freeze({
				path: "grapheme_mtl_merged_expanded_v1.json",
				size: 69_989,
			}),
			Object.freeze({ path: "conds.pt", size: 107_374 }),
			Object.freeze({ path: "Cangjie5_TC.json", size: 1_920_163 }),
		]),
		requestedLanguagesSupported: Object.freeze([
			"Polish",
			"English",
			"German",
			"Dutch",
			"Swedish",
			"Norwegian",
			"Danish",
			"Spanish",
		]),
		requestedLanguagesMissing: Object.freeze(["Vietnamese"]),
		voiceMode:
			"Built-in multilingual conditioning; cloning requires an authorized reference sample",
		runtime: Object.freeze({
			status: "BLOCKED",
			blockReason: [
				"The official package pins torch==2.6.0 and torchaudio==2.6.0, which have no standard ARM64 PyPI wheels on the selected runner.",
				"The V3 required artifact subset is approximately 2.99 GiB before runtime dependencies and temporary tensors are loaded.",
			],
			dependencies: Object.freeze(["torch==2.6.0", "torchaudio==2.6.0"]),
		}),
	}),
	model({
		id: "k2-fsa/OmniVoice",
		name: "OmniVoice",
		codeLicense: "Apache-2.0",
		weightLicense: "CC-BY-NC-4.0 / data-dependent non-commercial terms",
		licenseStatus: "BLOCKED_NONCOMMERCIAL",
		commercialEligible: false,
		sourceUrl: "https://github.com/k2-fsa/OmniVoice",
		modelCardUrl: "https://huggingface.co/k2-fsa/OmniVoice/blob/main/README.md",
		downloadSource: "Official Hugging Face model tree at the pinned revision",
		attribution:
			"Apache-2.0 code attribution; pretrained-data restrictions remain binding",
		referenceAudioPolicy:
			"No reference audio; cloning is NOT_TESTED without separately authorized audio",
		revision: "3fc979d1cd72492cd679c5ac2611e0d7ac047ba1",
		repositoryBytes: 3_267_465_820,
		requiredArtifactBytes: 3_267_465_820,
		artifactRepositories: Object.freeze([
			Object.freeze({
				id: "k2-fsa/OmniVoice",
				revision: "3fc979d1cd72492cd679c5ac2611e0d7ac047ba1",
				repositoryBytes: 3_267_465_820,
			}),
		]),
		requestedLanguagesSupported: Object.freeze([...REQUESTED_LANGUAGES]),
		requestedLanguagesMissing: Object.freeze([]),
		voiceMode: "Voice cloning requires an authorized reference sample",
		runtime: Object.freeze({
			status: "BLOCKED",
			blockReason: [
				"The pretrained weights are marked non-commercial because of their training data and are not eligible for this production candidate.",
				"The official PyTorch requirement has no standard ARM64 wheel on the selected runner, and the model repository is approximately 3.04 GiB.",
			],
			dependencies: Object.freeze([
				"torch>=2.4",
				"torchaudio>=2.4",
				"transformers>=5.3.0",
			]),
		}),
	}),
	model({
		id: "openbmb/VoxCPM2",
		name: "VoxCPM2",
		codeLicense: "Apache-2.0",
		weightLicense: "Apache-2.0",
		licenseStatus: "APPROVED",
		commercialEligible: true,
		sourceUrl: "https://github.com/OpenBMB/VoxCPM",
		modelCardUrl: "https://huggingface.co/openbmb/VoxCPM2",
		downloadSource: "Official Hugging Face model tree at the pinned revision",
		attribution:
			"Retain the Apache-2.0 notices and official OpenBMB attribution",
		referenceAudioPolicy:
			"No real-person reference audio; cloning requires an authorized sample",
		revision: "7936080b41163874f38610f46f438e2c0757f9fd",
		repositoryBytes: 4_960_731_830,
		requiredArtifactBytes: 4_960_731_830,
		artifactRepositories: Object.freeze([
			Object.freeze({
				id: "openbmb/VoxCPM2",
				revision: "7936080b41163874f38610f46f438e2c0757f9fd",
				repositoryBytes: 4_960_731_830,
			}),
		]),
		requestedLanguagesSupported: Object.freeze([...REQUESTED_LANGUAGES]),
		requestedLanguagesMissing: Object.freeze([]),
		voiceMode: "Voice cloning requires an authorized reference sample",
		runtime: Object.freeze({
			status: "BLOCKED",
			blockReason: [
				"The official PyTorch requirement has no standard ARM64 wheel on the selected runner.",
				"The pinned repository is approximately 4.62 GiB before PyTorch runtime overhead and is not a safe fit for the bounded CPU envelope.",
			],
			dependencies: Object.freeze([
				"torch>=2.5.0",
				"torchaudio>=2.5.0",
				"torchcodec",
			]),
		}),
	}),
]);

function readLinuxMemory() {
	try {
		const values = Object.fromEntries(
			fs
				.readFileSync("/proc/meminfo", "utf8")
				.split("\n")
				.map((line) => line.match(/^([A-Za-z]+):\s+(\d+)\s+kB$/))
				.filter(Boolean)
				.map(([, key, value]) => [key, Number(value) * 1024]),
		);
		return {
			totalBytes: values.MemTotal ?? null,
			availableBytes: values.MemAvailable ?? null,
		};
	} catch {
		return { totalBytes: os.totalmem(), availableBytes: os.freemem() };
	}
}

function readAvailableDiskBytes() {
	try {
		const output = execFileSync(
			"df",
			["-B1", "--output=avail", process.cwd()],
			{
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			},
		);
		const values = output
			.trim()
			.split(/\s+/)
			.filter((value) => /^\d+$/.test(value));
		return values.length > 0 ? Number(values.at(-1)) : null;
	} catch {
		return null;
	}
}

export function collectRunnerSnapshot() {
	const memory = readLinuxMemory();
	return {
		platform: process.platform,
		architecture: process.arch,
		cpuCount: os.cpus().length,
		totalMemoryBytes: memory.totalBytes,
		availableMemoryBytes: memory.availableBytes,
		availableDiskBytes: readAvailableDiskBytes(),
	};
}

export function validateMetadataSnapshot(snapshot) {
	for (const item of snapshot) {
		const expected = MODEL_MATRIX.find((candidate) => candidate.id === item.id);
		if (!expected)
			throw new Error(`Metadata mismatch: unexpected model ${item.id}`);
		if (
			item.revision !== expected.revision ||
			item.repositoryBytes !== expected.repositoryBytes
		) {
			throw new Error(
				`Metadata mismatch for ${item.id}: pinned revision or size changed`,
			);
		}
	}
	return true;
}

async function fetchTree(repoId, revision, fetchImpl) {
	const url = new URL(
		`https://huggingface.co/api/models/${repoId}/tree/${revision}`,
	);
	url.searchParams.set("recursive", "true");
	url.searchParams.set("expand", "true");
	const response = await fetchImpl(url, {
		headers: { "User-Agent": "OpenSlop-Phase-03.7-Preflight" },
	});
	if (!response.ok)
		throw new Error(`Metadata request failed: ${response.status} ${url}`);
	const tree = await response.json();
	if (!Array.isArray(tree))
		throw new Error(`Metadata response was not an array: ${url}`);
	return tree;
}

function sumTree(tree) {
	return tree
		.filter((entry) => entry.type === "file")
		.reduce((total, entry) => total + Number(entry.size ?? 0), 0);
}

function verifyRequiredArtifacts(tree, requiredArtifacts) {
	return requiredArtifacts.reduce((total, expected) => {
		const entry = tree.find(
			(candidate) =>
				candidate.type === "file" && candidate.path === expected.path,
		);
		if (!entry || Number(entry.size) !== expected.size) {
			throw new Error(`Metadata mismatch: required artifact ${expected.path}`);
		}
		return total + expected.size;
	}, 0);
}

export async function verifyRemoteMetadata(fetchImpl = globalThis.fetch) {
	const records = [];
	for (const candidate of MODEL_MATRIX) {
		const repositories = candidate.artifactRepositories ?? [
			{
				id: candidate.id,
				revision: candidate.revision,
				repositoryBytes: candidate.repositoryBytes,
			},
		];
		let requiredArtifactBytes = 0;
		for (const repository of repositories) {
			const tree = await fetchTree(
				repository.id,
				repository.revision,
				fetchImpl,
			);
			const repositoryBytes = sumTree(tree);
			if (repositoryBytes !== repository.repositoryBytes) {
				throw new Error(
					`Metadata mismatch for ${repository.id}: expected ${repository.repositoryBytes}, received ${repositoryBytes}`,
				);
			}
			if (repository.id === candidate.id && candidate.requiredArtifacts) {
				requiredArtifactBytes += verifyRequiredArtifacts(
					tree,
					candidate.requiredArtifacts,
				);
			} else {
				requiredArtifactBytes += repositoryBytes;
			}
		}
		records.push({
			id: candidate.id,
			revision: candidate.revision,
			repositoryBytes: candidate.repositoryBytes,
			requiredArtifactBytes,
		});
	}
	validateMetadataSnapshot(records);
	return records;
}

export function buildPreflightSummary({
	runner = collectRunnerSnapshot(),
	metadataVerification = { status: "NOT_TESTED", models: [] },
} = {}) {
	const models = MODEL_MATRIX.map((candidate) => ({
		id: candidate.id,
		name: candidate.name,
		codeLicense: candidate.codeLicense,
		weightLicense: candidate.weightLicense,
		licenseStatus: candidate.licenseStatus,
		commercialEligible: candidate.commercialEligible,
		downloadSource: candidate.downloadSource,
		attribution: candidate.attribution,
		referenceAudioPolicy: candidate.referenceAudioPolicy,
		revision: candidate.revision,
		repositoryBytes: candidate.repositoryBytes,
		requiredArtifactBytes: candidate.requiredArtifactBytes,
		requestedLanguagesSupported: candidate.requestedLanguagesSupported,
		requestedLanguagesMissing: candidate.requestedLanguagesMissing,
		voiceMode: candidate.voiceMode,
		runtimeStatus: candidate.runtime.status,
		runtimeBlockReason: candidate.runtime.blockReason,
		dependencies: candidate.runtime.dependencies,
	}));

	return {
		event: "tts_arm64_poc_preflight",
		runner,
		metadataVerification,
		downloadedModels: false,
		generatedAudio: false,
		voiceCloning: "NOT_TESTED",
		models,
		overall:
			metadataVerification.status === "PASS"
				? "ARM64_TTS_BENCHMARK_BLOCKED"
				: "ARM64_TTS_PREFLIGHT_BLOCKED",
	};
}

export async function runPreflight({
	verifyMetadata = false,
	fetchImpl = globalThis.fetch,
	runner = collectRunnerSnapshot(),
} = {}) {
	let metadataVerification = { status: "NOT_TESTED", models: [] };
	if (verifyMetadata) {
		try {
			const models = await verifyRemoteMetadata(fetchImpl);
			metadataVerification = { status: "PASS", models };
		} catch (error) {
			metadataVerification = {
				status: "BLOCKED",
				models: [],
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}
	return buildPreflightSummary({ runner, metadataVerification });
}

async function main() {
	const summary = await runPreflight({
		verifyMetadata: process.argv.includes("--verify-metadata"),
	});
	process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
	if (summary.metadataVerification.status === "BLOCKED") process.exitCode = 1;
}

const invokedPath = process.argv[1]
	? pathToFileURL(path.resolve(process.argv[1])).href
	: null;
if (invokedPath === import.meta.url) await main();
