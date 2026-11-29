import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadFile } from "../upload-file";

const { mockUpload, apiJson, uploadToSignedUrl, storageFrom, createClient } =
	vi.hoisted(() => ({
		mockUpload: vi.fn(),
		apiJson: vi.fn(),
		uploadToSignedUrl: vi.fn(),
		storageFrom: vi.fn(),
		createClient: vi.fn(),
	}));

vi.mock("@vercel/blob/client", () => ({ upload: mockUpload }));
vi.mock("@/lib/clients/http", () => ({ apiJson }));
vi.mock("@/lib/supabase/client", () => ({ createClient }));

const file = new File(["x"], "local.png", { type: "image/png" });

describe("runtime-config-driven browser uploads", () => {
	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(
					JSON.stringify({
						supabaseUrl: "http://127.0.0.1:54321",
						supabaseAnonKey: "anon-key",
						blobBaseUrl: "http://127.0.0.1:54321/storage/v1/object/public/blob",
						localBucket: "blob",
						localMode: true,
					}),
					{ status: 200 },
				),
			),
		);
		apiJson.mockResolvedValue({ token: "signed-token" });
		uploadToSignedUrl.mockResolvedValue({ error: null });
		storageFrom.mockReturnValue({ uploadToSignedUrl });
		createClient.mockResolvedValue({ storage: { from: storageFrom } });
	});

	it("uses the validated local bucket and blob base URL", async () => {
		await expect(uploadFile("image", file)).resolves.toMatch(
			"http://127.0.0.1:54321/storage/v1/object/public/blob/",
		);
		expect(mockUpload).not.toHaveBeenCalled();
		expect(storageFrom).toHaveBeenCalledWith("blob");
		expect(uploadToSignedUrl).toHaveBeenCalled();
	});
});
