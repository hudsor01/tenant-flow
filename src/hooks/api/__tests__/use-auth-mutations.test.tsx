/**
 * Auth Mutation Hooks Tests
 *
 * Covers the 3 mutation hooks in use-auth-mutations.ts:
 * - useSignOutMutation
 * - useSupabasePasswordResetMutation
 * - useChangePasswordMutation (SECURITY-CRITICAL: 3 reject branches)
 *
 * Mocked at the lib boundaries (createClient factory, get-cached-user,
 * frontend-logger, mutation-error-handler) and
 * the local ./use-auth surface (authKeys + useAuthCacheUtils).
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
	mockGetUser,
	mockSignOut,
	mockSignInWithPassword,
	mockResetPasswordForEmail,
	mockUpdateUser,
	mockGetCachedUser,
	mockClearAuthData,
	mockHandleMutationError,
	mockHandleMutationSuccess,
	mockLoggerInfo,
	mockLoggerError,
} = vi.hoisted(() => ({
	mockGetUser: vi.fn(),
	mockSignOut: vi.fn(),
	mockSignInWithPassword: vi.fn(),
	mockResetPasswordForEmail: vi.fn(),
	mockUpdateUser: vi.fn(),
	mockGetCachedUser: vi.fn(),
	mockClearAuthData: vi.fn(),
	mockHandleMutationError: vi.fn(),
	mockHandleMutationSuccess: vi.fn(),
	mockLoggerInfo: vi.fn(),
	mockLoggerError: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			getUser: mockGetUser,
			signOut: mockSignOut,
			signInWithPassword: mockSignInWithPassword,
			resetPasswordForEmail: mockResetPasswordForEmail,
			updateUser: mockUpdateUser,
		},
	}),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mockGetCachedUser,
}));

vi.mock("#lib/frontend-logger", () => ({
	logger: {
		info: mockLoggerInfo,
		error: mockLoggerError,
		warn: vi.fn(),
		debug: vi.fn(),
	},
}));

vi.mock("#lib/mutation-error-handler", () => ({
	handleMutationError: mockHandleMutationError,
	handleMutationSuccess: mockHandleMutationSuccess,
}));

vi.mock("../use-auth", () => ({
	authKeys: {
		supabase: {
			all: ["supabase-auth"],
			user: () => ["supabase-auth", "user"],
			session: () => ["supabase-auth", "session"],
		},
	},
	useAuthCacheUtils: () => ({ clearAuthData: mockClearAuthData }),
}));

import { AuthApiError, AuthSessionMissingError } from "@supabase/supabase-js";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import {
	SignOutIncompleteError,
	useChangePasswordMutation,
	useSignOutMutation,
	useSupabasePasswordResetMutation,
} from "../use-auth-mutations";

function renderWithClient<TReturn>(hook: () => TReturn): {
	result: { current: TReturn };
	queryClient: QueryClient;
} {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
			mutations: { retry: false },
		},
	});
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	const { result } = renderHook(hook, { wrapper });
	return { result, queryClient };
}

beforeEach(() => {
	vi.clearAllMocks();
	mockGetUser.mockResolvedValue({ data: { user: { id: "u" } }, error: null });
});

afterEach(() => {
	vi.resetAllMocks();
});

describe("useSignOutMutation", () => {
	it("calls clearAuthData on success", async () => {
		mockSignOut.mockResolvedValue({ error: null });

		const { result } = renderWithClient(() => useSignOutMutation());
		await result.current.mutateAsync();

		await waitFor(() => {
			expect(result.current.isSuccess).toBe(true);
		});
		// Every other session first, then this one (66.2-39 fix round 4, Part 8k).
		expect(mockSignOut.mock.calls).toEqual([
			[{ scope: "others" }],
			[{ scope: "local" }],
		]);
		expect(mockClearAuthData).toHaveBeenCalledTimes(1);
		expect(mockLoggerInfo).toHaveBeenCalledWith(
			expect.stringContaining("signed out"),
			expect.objectContaining({ action: "sign_out_success" }),
		);
	});

	it("toasts and sets isError when the first request errors (clearAuthData not called)", async () => {
		const failure = new Error("network down");
		mockSignOut.mockResolvedValue({ error: failure });

		const { result } = renderWithClient(() => useSignOutMutation());
		await expect(result.current.mutateAsync()).rejects.toMatchObject({
			message: expect.stringContaining("network down"),
		});

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
		// The second request is never sent after the first one fails.
		expect(mockSignOut.mock.calls).toEqual([[{ scope: "others" }]]);
		expect(mockClearAuthData).not.toHaveBeenCalled();
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			failure,
			"Sign out",
			"Sign out failed. Check your connection and try again.",
		);
		expect(mockLoggerError).not.toHaveBeenCalled();
	});

	it("only logs the failure when the caller shows it in the page (toastOnError: false)", async () => {
		mockSignOut.mockResolvedValue({ error: new Error("network down") });

		const { result } = renderWithClient(() =>
			useSignOutMutation({ toastOnError: false }),
		);
		await expect(result.current.mutateAsync()).rejects.toMatchObject({
			message: expect.stringContaining("network down"),
		});

		expect(mockHandleMutationError).not.toHaveBeenCalled();
		expect(mockLoggerError).toHaveBeenCalledWith(
			"Sign out failed",
			expect.objectContaining({ action: "sign_out_error" }),
		);
	});

	it("clears the auth data after a failed second request, whose browser session is gone", async () => {
		mockSignOut
			.mockResolvedValueOnce({ error: null })
			.mockResolvedValueOnce({ error: new Error("server error") });

		const { result } = renderWithClient(() => useSignOutMutation());
		await expect(result.current.mutateAsync()).rejects.toBeInstanceOf(
			SignOutIncompleteError,
		);

		expect(mockClearAuthData).toHaveBeenCalledTimes(1);
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			expect.any(SignOutIncompleteError),
			"Sign out",
			undefined,
		);
	});
});

// Part 8l: getUser() first. A session the server no longer accepts stops the
// sign-out with the incomplete outcome; the logouts would report success.
describe("useSignOutMutation, a session already ended on the server", () => {
	it.each([
		["403 session_not_found", new AuthSessionMissingError()],
		["401", new AuthApiError("invalid JWT", 401, "bad_jwt")],
		["403", new AuthApiError("forbidden", 403, undefined)],
	])(
		"%s: no 'others' request, the browser is signed out, incomplete",
		async (_label, error) => {
			mockGetUser.mockResolvedValue({ data: { user: null }, error });
			mockSignOut.mockResolvedValue({ error: null });

			const { result } = renderWithClient(() => useSignOutMutation());
			await expect(result.current.mutateAsync()).rejects.toMatchObject({
				name: "SignOutIncompleteError",
				cause: error,
				detail:
					"This browser was already signed out, so your other devices could not be signed out from here. Sign in and sign out again to end their sessions.",
			});
			expect(mockSignOut.mock.calls).toEqual([[{ scope: "local" }]]);
			expect(mockClearAuthData).toHaveBeenCalledTimes(1);
			expect(mockHandleMutationError).toHaveBeenCalledWith(
				expect.any(SignOutIncompleteError),
				"Sign out",
				undefined,
			);
		},
	);

	it.each([
		["a 5xx", new AuthApiError("server error", 500, undefined)],
		[
			"a 404 (the user is gone, and every session with it)",
			new AuthApiError("no user", 404, "user_not_found"),
		],
	])("%s from getUser() is left to the two logouts", async (_label, error) => {
		mockGetUser.mockResolvedValue({ data: { user: null }, error });
		mockSignOut.mockResolvedValue({ error: null });

		const { result } = renderWithClient(() => useSignOutMutation());
		await result.current.mutateAsync();

		expect(mockSignOut.mock.calls).toEqual([
			[{ scope: "others" }],
			[{ scope: "local" }],
		]);
	});
});

describe("useSupabasePasswordResetMutation", () => {
	it("calls resetPasswordForEmail with the update-password redirectTo", async () => {
		mockResetPasswordForEmail.mockResolvedValue({ error: null });

		const { result } = renderWithClient(() =>
			useSupabasePasswordResetMutation(),
		);
		await result.current.mutateAsync("owner@example.com");

		await waitFor(() => {
			expect(result.current.isSuccess).toBe(true);
		});
		expect(mockResetPasswordForEmail).toHaveBeenCalledWith(
			"owner@example.com",
			{ redirectTo: `${window.location.origin}/auth/update-password` },
		);
		expect(mockHandleMutationSuccess).toHaveBeenCalledWith(
			"Password reset",
			expect.stringContaining("check your email"),
		);
	});

	it("routes to handleMutationError on error", async () => {
		mockResetPasswordForEmail.mockResolvedValue({
			error: new Error("rate limited"),
		});

		const { result } = renderWithClient(() =>
			useSupabasePasswordResetMutation(),
		);
		await expect(
			result.current.mutateAsync("owner@example.com"),
		).rejects.toMatchObject({
			message: expect.stringContaining("rate limited"),
		});

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			expect.objectContaining({ message: "rate limited" }),
			"Password reset",
		);
	});
});

describe("useChangePasswordMutation (security-critical)", () => {
	const input = { currentPassword: "old-pw", newPassword: "new-pw" };

	it("rejects 'User not authenticated' and does NOT call updateUser when cached user has no email", async () => {
		mockGetCachedUser.mockResolvedValue({ id: "user-1", email: null });

		const { result } = renderWithClient(() => useChangePasswordMutation());
		await expect(result.current.mutateAsync(input)).rejects.toMatchObject({
			message: expect.stringContaining("User not authenticated"),
		});

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
		expect(mockGetCachedUser).toHaveBeenCalledTimes(1);
		expect(mockSignInWithPassword).not.toHaveBeenCalled();
		expect(mockUpdateUser).not.toHaveBeenCalled();
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			expect.objectContaining({ message: "User not authenticated" }),
			"Change password",
		);
		expect(mockHandleMutationSuccess).not.toHaveBeenCalled();
	});

	it("rejects 'Current password is incorrect' when re-auth fails (updateUser not called)", async () => {
		mockGetCachedUser.mockResolvedValue({
			id: "user-1",
			email: "owner@example.com",
		});
		mockSignInWithPassword.mockResolvedValue({
			data: null,
			error: new AuthApiError(
				"Invalid login credentials",
				400,
				"invalid_credentials",
			),
		});

		const { result } = renderWithClient(() => useChangePasswordMutation());
		const refusal = await result.current.mutateAsync(input).catch((e) => e);
		// An expected refusal: handleMutationError toasts it without a Sentry issue.
		expect(refusal).toBeInstanceOf(ExpectedRefusalError);
		expect(refusal).toMatchObject({
			message: "Current password is incorrect",
		});

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
		expect(mockSignInWithPassword).toHaveBeenCalledWith({
			email: "owner@example.com",
			password: "old-pw",
		});
		expect(mockUpdateUser).not.toHaveBeenCalled();
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			expect.objectContaining({ message: "Current password is incorrect" }),
			"Change password",
		);
		expect(mockHandleMutationSuccess).not.toHaveBeenCalled();
	});

	it("rethrows a re-auth failure that is not a wrong password, as the failure it is", async () => {
		mockGetCachedUser.mockResolvedValue({
			id: "user-1",
			email: "owner@example.com",
		});
		const outage = new AuthApiError(
			"Request rate limit reached",
			429,
			"over_request_rate_limit",
		);
		mockSignInWithPassword.mockResolvedValue({ data: null, error: outage });

		const { result } = renderWithClient(() => useChangePasswordMutation());
		const failure = await result.current.mutateAsync(input).catch((e) => e);
		expect(failure).toBe(outage);
		expect(failure).not.toBeInstanceOf(ExpectedRefusalError);
		expect(mockUpdateUser).not.toHaveBeenCalled();
		await waitFor(() => {
			expect(mockHandleMutationError).toHaveBeenCalledWith(
				outage,
				"Change password",
			);
		});
		expect(mockHandleMutationSuccess).not.toHaveBeenCalled();
	});

	it("rejects when updateUser errors after a successful re-auth", async () => {
		mockGetCachedUser.mockResolvedValue({
			id: "user-1",
			email: "owner@example.com",
		});
		mockSignInWithPassword.mockResolvedValue({ data: {}, error: null });
		mockUpdateUser.mockResolvedValue({
			data: null,
			error: new Error("weak password"),
		});

		const { result } = renderWithClient(() => useChangePasswordMutation());
		await expect(result.current.mutateAsync(input)).rejects.toMatchObject({
			message: expect.stringContaining("weak password"),
		});

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockHandleMutationError).toHaveBeenCalledWith(
			expect.objectContaining({ message: "weak password" }),
			"Change password",
		);
		// Dual-fire guard (parity with the other two reject branches): the
		// success handler must NOT fire on the updateUser-error path.
		expect(mockHandleMutationSuccess).not.toHaveBeenCalled();
	});

	it("happy path: calls updateUser({ password }) exactly once after re-auth", async () => {
		mockGetCachedUser.mockResolvedValue({
			id: "user-1",
			email: "owner@example.com",
		});
		mockSignInWithPassword.mockResolvedValue({ data: {}, error: null });
		mockUpdateUser.mockResolvedValue({
			data: { user: { id: "user-1" } },
			error: null,
		});

		const { result } = renderWithClient(() => useChangePasswordMutation());
		await result.current.mutateAsync(input);

		await waitFor(() => {
			expect(result.current.isSuccess).toBe(true);
		});
		expect(mockGetCachedUser).toHaveBeenCalledTimes(1);
		expect(mockSignInWithPassword).toHaveBeenCalledTimes(1);
		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockUpdateUser).toHaveBeenCalledWith({ password: "new-pw" });
		expect(mockHandleMutationSuccess).toHaveBeenCalledWith(
			"Change password",
			expect.stringContaining("updated successfully"),
		);
		expect(mockHandleMutationError).not.toHaveBeenCalled();
	});
});
