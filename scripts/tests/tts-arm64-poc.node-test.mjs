import test from "node:test";
import assert from "node:assert/strict";

import {
	MODEL_MATRIX,
	REQUESTED_LANGUAGES,
	buildPreflightSummary,
	validateMetadataSnapshot,
	verifyRemoteMetadata,
} from "../tts-arm64-poc.mjs";

test("records pinned model metadata and exact licensing fields", () => {
	assert.deepEqual(REQUESTED_LANGUAGES, [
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
	assert.equal(MODEL_MATRIX.length, 4);
	assert.equal(
		MODEL_MATRIX[0].artifactRepositories[1].revision,
		"ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
	);
	for (const model of MODEL_MATRIX) {
		assert.match(model.revision, /^[0-9a-f]{40}$/);
		assert.ok(model.codeLicense);
		assert.ok(model.weightLicense);
		assert.ok(model.sourceUrl.startsWith("https://"));
		assert.ok(model.modelCardUrl.startsWith("https://"));
		assert.ok(model.downloadSource);
		assert.ok(model.attribution);
		assert.ok(model.referenceAudioPolicy);
		assert.ok(Number.isSafeInteger(model.repositoryBytes));
		assert.ok(model.runtime.blockReason.length > 0);
	}
});

test("preflight stays fail-closed without downloading models or generating audio", () => {
	const summary = buildPreflightSummary({
		runner: {
			platform: "linux",
			architecture: "arm64",
			cpuCount: 2,
			availableMemoryBytes: 7_000_000_000,
			availableDiskBytes: 14_000_000_000,
		},
		metadataVerification: { status: "PASS", models: [] },
	});

	assert.equal(summary.downloadedModels, false);
	assert.equal(summary.generatedAudio, false);
	assert.equal(summary.voiceCloning, "NOT_TESTED");
	assert.equal(summary.overall, "ARM64_TTS_BENCHMARK_BLOCKED");
	assert.ok(summary.models.every((model) => model.runtimeStatus === "BLOCKED"));
});

test("rejects a metadata snapshot that changes a pinned revision or size", () => {
	const model = MODEL_MATRIX[0];
	assert.throws(
		() =>
			validateMetadataSnapshot([
				{
					id: model.id,
					revision: model.revision,
					repositoryBytes: model.repositoryBytes + 1,
				},
			]),
		/metadata mismatch/i,
	);
});

test("verifies metadata through Hugging Face tree endpoints without weight URLs", async () => {
	const requests = [];
	const response = async (url) => {
		requests.push(String(url));
		const match = String(url).match(
			/\/api\/models\/(.+)\/tree\/([0-9a-f]{40})/,
		);
		assert.ok(match, `unexpected metadata URL: ${url}`);
		const candidate = MODEL_MATRIX.find((model) =>
			(model.artifactRepositories ?? [model]).some(
				(repository) => repository.id === match[1],
			),
		);
		assert.ok(candidate);
		const repository = (candidate.artifactRepositories ?? [candidate]).find(
			(item) => item.id === match[1] && item.revision === match[2],
		);
		assert.ok(repository);
		const required =
			candidate.id === repository.id ? (candidate.requiredArtifacts ?? []) : [];
		const requiredBytes = required.reduce(
			(total, item) => total + item.size,
			0,
		);
		const fillerBytes = repository.repositoryBytes - requiredBytes;
		return {
			ok: true,
			json: async () => [
				...required.map((item) => ({
					type: "file",
					path: item.path,
					size: item.size,
				})),
				{ type: "file", path: "metadata-only-filler", size: fillerBytes },
			],
		};
	};

	const records = await verifyRemoteMetadata(response);
	assert.equal(records.length, MODEL_MATRIX.length);
	assert.ok(requests.every((url) => url.includes("/tree/")));
	assert.ok(
		requests.every(
			(url) => !url.includes("/resolve/") && !url.includes("/blobs/"),
		),
	);
});
