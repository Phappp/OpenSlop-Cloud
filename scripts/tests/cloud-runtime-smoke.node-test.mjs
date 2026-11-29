import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import {
	containsSensitiveValue,
	containsBuildId,
	sensitiveValuesFor,
	redactDiagnosticText,
	spawnManagedProcess,
	waitForHttp,
	waitForPort,
	terminateManagedProcess,
} from "../cloud-runtime-smoke.mjs";

const cwd = process.cwd();

async function freePort() {
	const server = createServer();
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const port = server.address().port;
	server.close();
	await once(server, "close");
	return port;
}

function nodeProcess(source) {
	return spawnManagedProcess({
		command: process.execPath,
		args: ["-e", source],
		cwd,
		env: { ...process.env },
	});
}

function httpServerSource(port) {
	return `
const http = require("node:http");
http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ path: request.url }));
}).listen(${port}, "127.0.0.1");
`;
}

test("ignores undefined sensitive-value slots", () => {
	assert.equal(
		containsSensitiveValue("Next.js rendered undefined data", [
			"synthetic-secret",
			undefined,
		]),
		false,
	);
	assert.equal(
		containsSensitiveValue("response contains synthetic-secret", [
			"synthetic-secret",
			undefined,
		]),
		true,
	);
});

test("accepts Next.js flight build metadata without a build-id asset path", () => {
	assert.equal(
		containsBuildId(
			'self.__next_f.push([1,"{\\"b\\":\\"build-123\\"}"])',
			"build-123",
		),
		true,
	);
});

test("ignores undefined synthetic fixture values", () => {
	assert.deepEqual(
		sensitiveValuesFor({
			OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY: "synthetic-secret",
			OPENSLOP_RUNTIME_SUPABASE_URL: undefined,
		}),
		["synthetic-secret"],
	);
});

test("waits for a real synthetic child process to bind and serve HTTP", async () => {
	const port = await freePort();
	const managed = nodeProcess(httpServerSource(port));
	try {
		await waitForPort({ managed, host: "127.0.0.1", port, timeoutMs: 2_000 });
		const response = await waitForHttp({
			managed,
			url: `http://127.0.0.1:${port}/ready`,
			timeoutMs: 2_000,
		});
		assert.equal(response.status, 200);
		assert.match(response.body, /ready/);
	} finally {
		await terminateManagedProcess(managed);
	}
});

test("reports early exit code and captured stderr before readiness", async () => {
	const managed = nodeProcess(
		'console.error("early child failure"); process.exit(17);',
	);
	const failure = waitForPort({
		managed,
		host: "127.0.0.1",
		port: await freePort(),
		timeoutMs: 2_000,
	});
	await assert.rejects(failure, /exited before readiness/);
	const exit = await managed.waitForExit();
	assert.equal(exit.code, 17);
	assert.match(exit.stderr, /early child failure/);
});

test("captures a spawn error without treating it as a timeout", async () => {
	const managed = spawnManagedProcess({
		command: "openslop-command-that-does-not-exist",
		args: [],
		cwd,
		env: { ...process.env },
	});
	const exit = await managed.waitForExit();
	assert.match(exit.spawnError, /ENOENT|not found|cannot find/i);
});

test("returns a nonzero child exit code", async () => {
	const managed = nodeProcess("process.exit(23);");
	const exit = await managed.waitForExit();
	assert.equal(exit.code, 23);
});

test("times out a live child and allows deterministic cleanup", async () => {
	const managed = nodeProcess("setTimeout(() => {}, 20_000);");
	try {
		await assert.rejects(
			waitForPort({
				managed,
				host: "127.0.0.1",
				port: await freePort(),
				timeoutMs: 100,
			}),
			/timed out/i,
		);
	} finally {
		const exit = await terminateManagedProcess(managed);
		assert.equal(exit.terminated, true);
	}
});

test("redacts sensitive stderr values from diagnostics", async () => {
	const secret = "synthetic-secret-for-test";
	const managed = nodeProcess(
		`console.error("OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY=${secret}"); process.exit(19);`,
	);
	const exit = await managed.waitForExit();
	const diagnostics = managed.getDiagnostics([secret]);
	assert.equal(exit.code, 19);
	assert.doesNotMatch(diagnostics, new RegExp(secret));
	assert.match(diagnostics, /\[REDACTED\]/);
});

test("redacts credential-like assignments even without explicit values", () => {
	const diagnostics = redactDiagnosticText(
		"Authorization: Bearer token-value OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY=secret-value",
	);
	assert.doesNotMatch(diagnostics, /token-value|secret-value/);
	assert.match(diagnostics, /\[REDACTED\]/);
});
