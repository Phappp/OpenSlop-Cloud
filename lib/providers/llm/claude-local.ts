import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import type {
	LanguageModelV3,
	LanguageModelV3StreamPart,
} from "@ai-sdk/provider";
import { AssetBundle } from "@/lib/api/asset-bundle";
import { BLOB_BASE_URL } from "@/lib/blob";
import type { LLMRequest, LLMProvider } from "./base";
import type { AgentModel } from "./agent-model";
import { z } from "zod";

const native = join(
	homedir(),
	".local",
	"bin",
	process.platform === "win32" ? "claude.exe" : "claude",
);
const bin = existsSync(native) ? native : "claude";
function options() {
	const env = { ...process.env };
	for (const key of Object.keys(env))
		if (/^(ANTHROPIC_|CLAUDE_|CLAUDECODE|.*SECRET.*|.*API_KEY$)/i.test(key))
			delete env[key];
	return { cwd: tmpdir(), windowsHide: true, env };
}
export async function account() {
	const { stdout } = await promisify(execFile)(
		bin,
		["auth", "status", "--json"],
		{ ...options(), timeout: 10000 },
	).catch((e) => {
		if (e.code === 1 && e.stdout) return { stdout: e.stdout };
		throw new Error("Claude Code CLI unavailable");
	});
	const status = JSON.parse(stdout);
	return {
		connected: status.loggedIn === true && status.authMethod === "claude.ai",
		email: status.email ?? null,
		plan: status.subscriptionType ?? null,
	};
}
export async function changeAccount(action: "login" | "logout") {
	await promisify(execFile)(
		bin,
		["auth", action, ...(action === "login" ? ["--claudeai"] : [])],
		{ ...options(), timeout: 120000 },
	);
}

async function imageBlock(value: string) {
	const url = new URL(value);
	const local = /^\/last-signal\/[1-4]\.png$/.test(url.pathname);
	let bytes: Buffer;
	if (local) {
		const { readFile } = await import("node:fs/promises");
		bytes = await readFile(
			join(process.cwd(), "public", "last-signal", url.pathname.slice(-5)),
		);
	} else {
		if (
			!/^data:image\/(png|jpeg|webp|gif);base64,/.test(value) &&
			!AssetBundle.holds(value) &&
			!value.startsWith(BLOB_BASE_URL + "/assets/")
		)
			throw new Error("Upload external references to OpenSlop first");
		const response = await fetch(value, {
			redirect: "error",
			signal: AbortSignal.timeout(20000),
		});
		if (!response.ok) throw new Error("Reference image unavailable");
		bytes = Buffer.from(await response.arrayBuffer());
	}
	const sharp = (await import("sharp")).default;
	const data = await sharp(bytes)
		.resize({
			width: 1024,
			height: 1024,
			fit: "inside",
			withoutEnlargement: true,
		})
		.jpeg()
		.toBuffer();
	return {
		type: "image",
		source: {
			type: "base64",
			media_type: "image/jpeg",
			data: data.toString("base64"),
		},
	};
}

async function* run(p: LLMRequest, signal?: AbortSignal) {
	if (!["sonnet", "opus", "haiku"].includes(p.model))
		throw new Error("Unknown Claude Code model");
	if (!(await account()).connected)
		throw new Error("Sign in to Claude Code in Settings → Models");
	const content = await Promise.all((p.referenceImages ?? []).map(imageBlock));
	const message = {
		type: "user",
		message: {
			role: "user",
			content: [
				...content,
				{
					type: "text",
					text: [p.systemPrompt, p.prompt].filter(Boolean).join("\n\n"),
				},
			],
		},
	};
	const child = spawn(
		bin,
		[
			"-p",
			"--safe-mode",
			"--tools",
			"",
			"--no-session-persistence",
			"--model",
			p.model,
			"--input-format",
			"stream-json",
			"--output-format",
			"stream-json",
			"--verbose",
			"--include-partial-messages",
		],
		{ ...options(), signal, timeout: 600000 },
	);
	child.stderr.resume();
	child.stdin.on("error", () => {});
	child.on("error", () => child.stdout.destroy());
	const lines = createInterface({ input: child.stdout });
	child.stdin.end(JSON.stringify(message) + "\n");
	let sent = false;
	try {
		for await (const line of lines) {
			if (!line.trim()) continue;
			const event = JSON.parse(line);
			if (
				event.type === "stream_event" &&
				event.event?.delta?.type === "text_delta"
			) {
				sent = true;
				yield event.event.delta.text as string;
			}
			if (event.type === "result") {
				if (event.is_error || event.subtype !== "success")
					throw new Error(
						"Claude Code failed. Check account limits and model access.",
					);
				if (!sent && event.result) yield String(event.result);
				if (!sent && !event.result) throw new Error("Empty Claude response");
				return;
			}
		}
		throw new Error("Claude Code stopped before completion");
	} finally {
		lines.close();
		if (child.exitCode === null) child.kill();
	}
}

type EditorResponse =
	| { tool: string; input: Record<string, unknown> }
	| { text: string };

function decodeXml(value: string) {
	return value
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");
}

function parseParameter(value: string): unknown {
	const content = decodeXml(
		value
			.trim()
			.replace(/^<!\[CDATA\[/, "")
			.replace(/\]\]>$/, "")
			.trim(),
	);
	if (!content) return "";
	try {
		return JSON.parse(content);
	} catch {
		return content;
	}
}

const editorResponseSchema = z.union([
	z.object({
		tool: z.string(),
		input: z.record(z.string(), z.unknown()),
	}),
	z.object({ text: z.string() }),
]);

function parseJsonEditorResponse(value: string): EditorResponse {
	return editorResponseSchema.parse(JSON.parse(value));
}

/** Claude Code can emit its legacy XML tool envelope when tools are described in the prompt. */
function parseEditorResponse(raw: string): EditorResponse {
	const clean = raw
		.trim()
		.replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, "")
		.trim();
	try {
		return parseJsonEditorResponse(clean);
	} catch {
		// Some CLI builds add a short preamble around the JSON object.
		const firstObject = clean.indexOf("{");
		const lastObject = clean.lastIndexOf("}");
		if (firstObject >= 0 && lastObject > firstObject) {
			try {
				return parseJsonEditorResponse(
					clean.slice(firstObject, lastObject + 1),
				);
			} catch {
				// Fall through to the legacy XML tool envelope.
			}
		}

		// Keep the JSON contract first, but accept the legacy envelope emitted by
		// Claude Code itself. It may be truncated before its closing tags arrive.
		const invocation = clean.match(/<invoke\b[\s\S]*?(?:<\/invoke>|$)/i);
		const name = clean.match(/<invoke\b[^>]*\bname=["']([^"']+)["']/i)?.[1];
		if (!invocation || !name) {
			const toolCall = clean.match(
				/<tool[_-]call\b[^>]*\bname=["']([^"']+)["'][^>]*>([\s\S]*?)(?:<\/tool[_-]call>|$)/i,
			);
			if (!toolCall)
				throw new Error("Claude Code returned an invalid editor response");
			return { tool: toolCall[1], input: {} };
		}
		const body = invocation[0];
		const input: Record<string, unknown> = {};
		const parameters = body.matchAll(
			/<parameter\s+name=["']([^"']+)["'][^>]*>([\s\S]*?)(?:<\/parameter>|(?=<parameter\b)|<\/invoke>|$)/gi,
		);
		for (const parameter of parameters)
			input[parameter[1]] = parseParameter(parameter[2]);
		return { tool: name, input };
	}
}

export class ClaudeLocal implements LLMProvider {
	async validate() {
		return (await account()).connected
			? { ok: true as const }
			: { ok: false as const, error: "Sign in to Claude Code" };
	}
	async generate(p: LLMRequest) {
		let text = "";
		for await (const part of run(p)) text += part;
		return { output: { text, model: p.model }, costUsd: 0 };
	}
	async *stream(p: LLMRequest) {
		for await (const text of run(p)) yield { text, done: false };
		yield { text: "", done: true };
		return 0;
	}
	agentModel(modelId: string): AgentModel {
		const model: LanguageModelV3 = {
			specificationVersion: "v3",
			provider: "claude-local",
			modelId,
			supportedUrls: {},
			async doGenerate() {
				throw new Error("Use streamed editor turns");
			},
			async doStream({ prompt, tools, toolChoice, abortSignal }) {
				const allowed =
					toolChoice?.type === "none"
						? []
						: (tools ?? []).filter((t) => t.type === "function");
				const instruction =
					'You are the OpenSlop editor. Follow the system instructions in the transcript. Respond with ONLY one JSON object, either {"text":"your reply"} or {"tool":"tool name","input":{}} for one available editor tool. Tools and transcript follow.';
				let raw = "";
				for await (const part of run(
					{
						model: modelId,
						prompt: instruction + JSON.stringify({ tools: allowed, prompt }),
					},
					abortSignal,
				))
					raw += part;
				const result = parseEditorResponse(raw);
				const parts: LanguageModelV3StreamPart[] = [
					{ type: "stream-start", warnings: [] },
				];
				if ("tool" in result) {
					if (!allowed.some((t) => t.name === result.tool))
						throw new Error("Unknown editor tool");
					parts.push({
						type: "tool-call",
						toolCallId: randomUUID(),
						toolName: result.tool,
						input: JSON.stringify(result.input),
					});
				} else
					parts.push(
						{ type: "text-start", id: "reply" },
						{ type: "text-delta", id: "reply", delta: result.text },
						{ type: "text-end", id: "reply" },
					);
				parts.push({
					type: "finish",
					finishReason: {
						unified: "tool" in result ? "tool-calls" : "stop",
						raw: undefined,
					},
					usage: {
						inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
						outputTokens: { total: 0, text: 0, reasoning: 0 },
					},
				});
				return {
					stream: new ReadableStream<LanguageModelV3StreamPart>({
						start(c) {
							for (const part of parts) c.enqueue(part);
							c.close();
						},
					}),
				};
			},
		};
		return {
			model,
			modelId,
			providerOptions: {},
			cachedPrefix: {},
			costOf: () => 0,
		};
	}
}
