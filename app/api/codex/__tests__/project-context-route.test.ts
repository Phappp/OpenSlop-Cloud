import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockGetUser = vi.fn();
vi.mock("@/lib/api/auth", () => ({ getUser: () => mockGetUser() }));

const mockOwnsProject = vi.fn();
vi.mock("@/lib/api/projects", () => ({
	ownsProject: (...args: unknown[]) => mockOwnsProject(...args),
}));

const mockReadProjectContext = vi.fn();
vi.mock("@/lib/api/project-context", () => ({
	readProjectContext: (...args: unknown[]) => mockReadProjectContext(...args),
}));

const mockStreamCodexContextTurn = vi.fn();
vi.mock("@/lib/codex/app-server", () => ({
	streamCodexContextTurn: (...args: unknown[]) =>
		mockStreamCodexContextTurn(...args),
}));

const { POST } = await import("@/app/api/codex/project-context/route");

const PROJECT_ID = "00000000-0000-4000-8000-000000000001";
const request = (body: unknown) =>
	new NextRequest("http://localhost:3001/api/codex/project-context", {
		method: "POST",
		body: JSON.stringify(body),
		headers: { "Content-Type": "application/json" },
	});

async function* events() {
	yield { type: "started", threadId: "thread-test", projectId: PROJECT_ID };
	yield { type: "delta", text: "{}" };
	yield {
		type: "completed",
		threadId: "thread-test",
		turnId: "turn-test",
		response: {},
	};
}

describe("POST /api/codex/project-context", () => {
	beforeEach(() => {
		mockGetUser.mockReset();
		mockOwnsProject.mockReset();
		mockReadProjectContext.mockReset();
		mockStreamCodexContextTurn.mockReset();
		mockGetUser.mockResolvedValue({ id: "user-1" });
		mockOwnsProject.mockResolvedValue(true);
		mockReadProjectContext.mockResolvedValue({ projectId: PROJECT_ID });
		mockStreamCodexContextTurn.mockReturnValue(events());
	});

	it("rejects unauthenticated requests before reading project data", async () => {
		mockGetUser.mockResolvedValue(null);

		const response = await POST(
			request({ projectId: PROJECT_ID, prompt: "read" }),
		);

		expect(response.status).toBe(401);
		expect(mockReadProjectContext).not.toHaveBeenCalled();
	});

	it("rejects a project the authenticated user does not own", async () => {
		mockOwnsProject.mockResolvedValue(false);

		const response = await POST(
			request({ projectId: PROJECT_ID, prompt: "read" }),
		);

		expect(response.status).toBe(404);
		expect(mockReadProjectContext).not.toHaveBeenCalled();
	});

	it("injects the authenticated host context and streams one Codex turn", async () => {
		const response = await POST(
			request({ projectId: PROJECT_ID, prompt: "Analyze this project" }),
		);

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/event-stream");
		expect(mockReadProjectContext).toHaveBeenCalledWith(PROJECT_ID, "user-1");
		expect(mockStreamCodexContextTurn).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: "Analyze this project",
				context: { projectId: PROJECT_ID },
			}),
		);
		expect(await response.text()).toContain('"type":"completed"');
	});

	it("rejects model-controlled project selectors in the host action", async () => {
		const response = await POST(
			request({
				projectId: PROJECT_ID,
				prompt: "read",
				selectedProjectId: "00000000-0000-4000-8000-000000000002",
			}),
		);

		expect(response.status).toBe(400);
		expect(mockStreamCodexContextTurn).not.toHaveBeenCalled();
	});
});
