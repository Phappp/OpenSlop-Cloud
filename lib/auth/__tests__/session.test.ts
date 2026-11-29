import { beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithOtp, signInWithOAuth, signInWithPasswordFn, signOutFn } =
	vi.hoisted(() => ({
		signInWithOtp: vi.fn(),
		signInWithOAuth: vi.fn(),
		signInWithPasswordFn: vi.fn(),
		signOutFn: vi.fn(),
	}));

vi.mock("@/lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			signInWithOtp,
			signInWithOAuth,
			signInWithPassword: signInWithPasswordFn,
			signOut: signOutFn,
		},
	}),
}));

import {
	sendMagicLink,
	signInWithGoogle,
	signInWithPassword,
	signOut,
} from "../session";

const CALLBACK = "https://app.test/auth/callback";

beforeEach(() => {
	signInWithOtp.mockResolvedValue({ error: null });
	signInWithOAuth.mockResolvedValue({ error: null });
	signInWithPasswordFn.mockResolvedValue({ error: null });
	signOutFn.mockResolvedValue({ error: null });
	vi.stubGlobal("window", { location: { origin: "https://app.test" } });
});

describe("sendMagicLink", () => {
	it("omits shouldCreateUser and data when not supplied", async () => {
		await sendMagicLink({ email: "a@b.com" });

		expect(signInWithOtp).toHaveBeenCalledWith({
			email: "a@b.com",
			options: { emailRedirectTo: CALLBACK },
		});
	});

	it("includes shouldCreateUser only when explicitly false", async () => {
		await sendMagicLink({ email: "a@b.com", shouldCreateUser: true });
		expect(signInWithOtp).toHaveBeenLastCalledWith({
			email: "a@b.com",
			options: { emailRedirectTo: CALLBACK },
		});

		await sendMagicLink({ email: "a@b.com", shouldCreateUser: false });
		expect(signInWithOtp).toHaveBeenLastCalledWith({
			email: "a@b.com",
			options: { emailRedirectTo: CALLBACK, shouldCreateUser: false },
		});
	});

	it("forwards otp data when supplied", async () => {
		await sendMagicLink({ email: "a@b.com", data: { plan: "pro" } });

		expect(signInWithOtp).toHaveBeenCalledWith({
			email: "a@b.com",
			options: { emailRedirectTo: CALLBACK, data: { plan: "pro" } },
		});
	});

	it("throws the Supabase error", async () => {
		const error = new Error("rate limited");
		signInWithOtp.mockResolvedValue({ error });

		await expect(sendMagicLink({ email: "a@b.com" })).rejects.toBe(error);
	});
});

describe("signInWithGoogle", () => {
	it("requests the Google provider with the callback redirect", async () => {
		await signInWithGoogle();

		expect(signInWithOAuth).toHaveBeenCalledWith({
			provider: "google",
			options: { redirectTo: CALLBACK },
		});
	});

	it("throws when the provider redirect fails", async () => {
		signInWithOAuth.mockResolvedValue({ error: new Error("oauth down") });

		await expect(signInWithGoogle()).rejects.toThrow("oauth down");
	});
});

describe("signInWithPassword", () => {
	it("delegates email and password to Supabase", async () => {
		await signInWithPassword({
			email: "local@openslop.local",
			password: "private-password",
		});

		expect(signInWithPasswordFn).toHaveBeenCalledWith({
			email: "local@openslop.local",
			password: "private-password",
		});
	});

	it("throws when password authentication fails", async () => {
		signInWithPasswordFn.mockResolvedValue({
			error: new Error("invalid credentials"),
		});

		await expect(
			signInWithPassword({ email: "a@b.com", password: "wrong" }),
		).rejects.toThrow("invalid credentials");
	});
});

describe("signOut", () => {
	it("delegates to the Supabase client", async () => {
		await signOut();

		expect(signOutFn).toHaveBeenCalledTimes(1);
	});

	it("throws when the session cannot be cleared", async () => {
		signOutFn.mockResolvedValue({ error: new Error("network") });

		await expect(signOut()).rejects.toThrow("network");
	});
});
