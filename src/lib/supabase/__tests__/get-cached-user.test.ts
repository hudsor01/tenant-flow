import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted mocks ──────────────────────────────────────────

const { mockGetUser } = vi.hoisted(() => ({
	mockGetUser: vi.fn(),
}));

const { mockCreateBrowserClient } = vi.hoisted(() => ({
	mockCreateBrowserClient: vi.fn(() => ({
		auth: { getUser: mockGetUser },
	})),
}));

// ── Module mocks ───────────────────────────────────────────

vi.mock("@supabase/ssr", () => ({
	createBrowserClient: mockCreateBrowserClient,
}));

vi.mock("#env", () => ({
	env: {
		NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "mock-anon-key",
	},
}));

import { QueryClient } from "@tanstack/react-query";
import { authKeys } from "#hooks/api/use-auth";
import {
	authUserQueryOptions,
	getCachedUser,
	setQueryClientRef,
} from "../get-cached-user";

// ── Tests ──────────────────────────────────────────────────

describe("getCachedUser", () => {
	const mockUser = {
		id: "user-123",
		email: "test@example.com",
		app_metadata: {},
		user_metadata: {},
		aud: "authenticated",
		created_at: "2024-01-01",
	};

	beforeEach(() => {
		vi.clearAllMocks();
		// Reset the module-level queryClientRef by setting it to null
		setQueryClientRef(null);

		mockGetUser.mockResolvedValue({
			data: { user: mockUser },
			error: null,
		});
	});

	it("returns user from supabase.auth.getUser() when no QueryClient is set", async () => {
		const user = await getCachedUser();

		expect(user).toEqual(mockUser);
		expect(mockGetUser).toHaveBeenCalledOnce();
	});

	it("uses getUser() and not getSession() for server-validated auth", async () => {
		await getCachedUser();

		// Verify getUser was called (security requirement per CLAUDE.md)
		expect(mockGetUser).toHaveBeenCalledOnce();
	});

	it("returns null when getUser() returns no user", async () => {
		mockGetUser.mockResolvedValue({
			data: { user: null },
			error: null,
		});

		const user = await getCachedUser();

		expect(user).toBeNull();
	});

	it("returns null when getUser() returns an error", async () => {
		mockGetUser.mockResolvedValue({
			data: { user: null },
			error: { message: "invalid session" },
		});

		const user = await getCachedUser();

		expect(user).toBeNull();
	});

	it("returns cached user from QueryClient when available", async () => {
		const mockQueryClient = new QueryClient();
		vi.spyOn(mockQueryClient, "getQueryData").mockReturnValue(mockUser);

		setQueryClientRef(mockQueryClient);

		const user = await getCachedUser();

		expect(user).toEqual(mockUser);
		expect(mockQueryClient.getQueryData).toHaveBeenCalledWith(["auth", "user"]);
		// Should NOT call supabase.auth.getUser() when cache hit
		expect(mockGetUser).not.toHaveBeenCalled();
	});

	it("falls back to getUser() when QueryClient cache returns null", async () => {
		const mockQueryClient = new QueryClient();
		vi.spyOn(mockQueryClient, "getQueryData").mockReturnValue(null);

		setQueryClientRef(mockQueryClient);

		const user = await getCachedUser();

		expect(user).toEqual(mockUser);
		expect(mockQueryClient.getQueryData).toHaveBeenCalledWith(["auth", "user"]);
		expect(mockGetUser).toHaveBeenCalledOnce();
	});

	it("falls back to getUser() when QueryClient cache returns undefined", async () => {
		const mockQueryClient = new QueryClient();
		vi.spyOn(mockQueryClient, "getQueryData").mockReturnValue(undefined);

		setQueryClientRef(mockQueryClient);

		const user = await getCachedUser();

		expect(user).toEqual(mockUser);
		expect(mockGetUser).toHaveBeenCalledOnce();
	});
});

describe("getCachedUser shares one getUser() per miss (QA 2026-11-28 API-02)", () => {
	const user = { id: "user-9", email: "nine@example.com" };

	beforeEach(() => {
		vi.clearAllMocks();
		setQueryClientRef(null);
		mockGetUser.mockResolvedValue({ data: { user }, error: null });
	});

	it("keys the shared query on authKeys.user()", () => {
		expect(authUserQueryOptions().queryKey).toEqual(authKeys.user());
	});

	it("sends one request for concurrent callers with no QueryClient", async () => {
		const results = await Promise.all([
			getCachedUser(),
			getCachedUser(),
			getCachedUser(),
			getCachedUser(),
		]);
		expect(results).toEqual([user, user, user, user]);
		expect(mockGetUser).toHaveBeenCalledOnce();

		// Settled: the next miss asks again rather than replaying a stale answer.
		await getCachedUser();
		expect(mockGetUser).toHaveBeenCalledTimes(2);
	});

	it("sends one request for concurrent callers on an empty cache, and caches it", async () => {
		const queryClient = new QueryClient();
		setQueryClientRef(queryClient);

		const results = await Promise.all([
			getCachedUser(),
			getCachedUser(),
			getCachedUser(),
			getCachedUser(),
		]);
		expect(results).toEqual([user, user, user, user]);
		expect(mockGetUser).toHaveBeenCalledOnce();
		expect(queryClient.getQueryData(authKeys.user())).toEqual(user);

		await getCachedUser();
		expect(mockGetUser).toHaveBeenCalledOnce();
	});

	it("joins the provider's own in-flight user query instead of sending another", async () => {
		const queryClient = new QueryClient();
		setQueryClientRef(queryClient);

		const providerFetch = queryClient.query(authUserQueryOptions());
		const user1 = await getCachedUser();
		await providerFetch;

		expect(user1).toEqual(user);
		expect(mockGetUser).toHaveBeenCalledOnce();
	});

	it("re-checks a cached sign-out rather than trusting it", async () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(authKeys.user(), null);
		setQueryClientRef(queryClient);

		expect(await getCachedUser()).toEqual(user);
		expect(mockGetUser).toHaveBeenCalledOnce();
	});
});

describe("setQueryClientRef", () => {
	it("sets the QueryClient reference used by getCachedUser", async () => {
		const mockQueryClient = new QueryClient();
		vi.spyOn(mockQueryClient, "getQueryData").mockReturnValue({
			id: "cached-user",
			email: "cached@example.com",
		});

		setQueryClientRef(mockQueryClient);

		const user = await getCachedUser();

		expect(user).toEqual({
			id: "cached-user",
			email: "cached@example.com",
		});
	});
});
