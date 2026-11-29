/**
 * The callback's Supabase client forwards the browser's user agent (QA
 * 2026-11-28 L-21): the session verifyOtp and the code exchange create is
 * recorded with the User-Agent GoTrue receives, which is this route's
 * runtime's unless the request's is passed on.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClientMock, verifyOtpMock } = vi.hoisted(() => ({
	createServerClientMock: vi.fn(),
	verifyOtpMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
	createServerClient: createServerClientMock,
}));

vi.mock("next/headers", () => ({
	cookies: async () => ({ getAll: () => [], set: () => undefined }),
}));

vi.mock("#env", () => ({
	env: {
		NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
	},
}));

import { GET } from "../route";

beforeEach(() => {
	vi.clearAllMocks();
	verifyOtpMock.mockResolvedValue({
		data: { session: { access_token: "t" } },
		error: null,
	});
	createServerClientMock.mockReturnValue({
		auth: { verifyOtp: verifyOtpMock },
	});
});

function headersPassed(): Record<string, string> | undefined {
	const options = createServerClientMock.mock.calls[0]?.[2] as
		| { global?: { headers?: Record<string, string> } }
		| undefined;
	return options?.global?.headers;
}

describe("auth callback forwards the user agent (L-21)", () => {
	it("passes the request's User-Agent to the Supabase client", async () => {
		const request = new NextRequest(
			"http://localhost:3050/auth/callback?token_hash=abc&type=signup",
			{ headers: { "user-agent": "Mozilla/5.0 (iPhone) Safari/605.1" } },
		);
		const response = await GET(request);

		expect(response.status).toBe(307);
		expect(verifyOtpMock).toHaveBeenCalledOnce();
		expect(headersPassed()).toEqual({
			"user-agent": "Mozilla/5.0 (iPhone) Safari/605.1",
		});
	});

	it("passes an empty user agent when the request has none", async () => {
		await GET(
			new NextRequest(
				"http://localhost:3050/auth/callback?token_hash=abc&type=signup",
			),
		);
		expect(headersPassed()).toEqual({ "user-agent": "" });
	});
});
