import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
	streamCodexContextTurn,
	validateCodexContextResponse,
} from "../app-server";
import { ProjectContextSchema } from "../project-context-schema";
import { ScriptSettingsSchema } from "@/lib/project/types";
import { VideoSettingsSchema } from "@/lib/project/video-settings";

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";

const context = ProjectContextSchema.parse({
	projectId: PROJECT_ID,
	title: "Context test",
	sceneCount: 1,
	settings: {
		script: ScriptSettingsSchema.parse({}),
		video: VideoSettingsSchema.parse({}),
	},
	modelReferences: {},
	scenes: [
		{
			id: "scene-1",
			index: 1,
			description: "Image prompt",
			narration: "Narration",
			imagePrompts: [{ elementId: "image-1", prompt: "Image prompt" }],
			elements: [{ id: "image-1", type: "image", text: "Image prompt" }],
		},
	],
	media: [],
	generation: [
		{
			elementId: "image-1",
			status: "generated",
			connectorType: "image",
			resultAvailable: true,
			error: null,
		},
	],
	jobs: [],
	truncation: {
		truncated: false,
		omittedScenes: 0,
		omittedMedia: 0,
		omittedGeneration: 0,
		omittedJobs: 0,
		serializedBytes: 0,
		budgetBytes: 32768,
	},
});

class FakeChild extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly stdin = new PassThrough();
	readonly kill = vi.fn(() => {
		this.emit("close", 0);
		return true;
	});
	readonly messages: Record<string, unknown>[] = [];

	constructor() {
		super();
		this.stdin.on("finish", () => queueMicrotask(() => this.emit("close", 0)));
		this.stdin.on("data", (chunk) => {
			for (const line of String(chunk).split("\n").filter(Boolean)) {
				const message = JSON.parse(line) as Record<string, unknown>;
				this.messages.push(message);
				const id = message.id;
				switch (message.method) {
					case "initialize":
						this.send({ id, result: { userAgent: "test" } });
						break;
					case "thread/start":
						this.send({
							id,
							result: { thread: { id: "thread-test" } },
						});
						break;
					case "turn/start":
						this.send({
							id,
							result: { turn: { id: "turn-test" } },
						});
						queueMicrotask(() => {
							this.send({
								method: "item/agentMessage/delta",
								params: {
									threadId: "thread-test",
									turnId: "turn-test",
									delta: JSON.stringify({
										projectId: PROJECT_ID,
										title: "Context test",
										sceneCount: 1,
										sceneDescriptions: ["Image prompt"],
										narrationAvailable: true,
										generationStatus: [
											{ elementId: "image-1", status: "generated" },
										],
										jobs: [],
									}),
								},
							});
							this.send({
								method: "turn/completed",
								params: {
									threadId: "thread-test",
									turn: { id: "turn-test", status: "completed" },
								},
							});
						});
						break;
					case "turn/interrupt":
						this.send({ id, result: {} });
						break;
				}
			}
		});
	}

	send(message: Record<string, unknown>) {
		queueMicrotask(() => this.stdout.write(`${JSON.stringify(message)}\n`));
	}
}

describe("validateCodexContextResponse", () => {
	it("accepts only a response that matches the supplied project context", () => {
		const response = validateCodexContextResponse(
			JSON.stringify({
				projectId: PROJECT_ID,
				title: "Context test",
				sceneCount: 1,
				sceneDescriptions: ["Image prompt"],
				narrationAvailable: true,
				generationStatus: [{ elementId: "image-1", status: "generated" }],
				jobs: [],
			}),
			context,
		);

		expect(response.projectId).toBe(PROJECT_ID);
	});

	it("rejects a response that changes the project identity", () => {
		expect(() =>
			validateCodexContextResponse(
				JSON.stringify({
					projectId: "00000000-0000-4000-8000-000000000002",
					title: "Context test",
					sceneCount: 1,
					sceneDescriptions: ["Image prompt"],
					narrationAvailable: true,
					generationStatus: [],
					jobs: [],
				}),
				context,
			),
		).toThrow("Codex response project id does not match context");
	});
});

describe("streamCodexContextTurn", () => {
	it("uses the verified protocol, streams deltas, and cleans up the child", async () => {
		const child = new FakeChild();
		const events = [];
		for await (const event of streamCodexContextTurn(
			{ cwd: "C:\\openslop", prompt: "Analyze this project", context },
			{
				resolveCli: () => ({ nodePath: "node", scriptPath: "codex.js" }),
				spawn: () => child,
			},
		)) {
			events.push(event);
		}

		expect(events.map((event) => event.type)).toEqual([
			"started",
			"delta",
			"completed",
		]);
		expect(child.kill).not.toHaveBeenCalled();
		const turn = child.messages.find(
			(message) => message.method === "turn/start",
		);
		expect(turn).toBeDefined();
		expect(JSON.stringify(turn)).toContain("Analyze this project");
		expect(JSON.stringify(turn)).toContain("<openslop-project-context>");
	});
});
