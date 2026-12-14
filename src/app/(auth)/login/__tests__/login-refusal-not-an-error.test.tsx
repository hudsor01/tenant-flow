/**
 * @vitest-environment jsdom
 * A wrong password on /login is the person's to fix, not a fault in the app
 * (TENANT-FLOW-1Q, 2026-12-08: two mistyped passwords opened a Sentry issue).
 *
 * The page logged every refused sign-in with `logger.error`, which opens an
 * issue. A refusal Supabase Auth makes because of what was typed
 * (`invalid_credentials`) or not done yet (`email_not_confirmed`) is now a
 * warning log; any other refusal (a rate limit, an outage) is still an error.
 */

import { AuthApiError } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithPassword, logWarn, logError, push } = vi.hoisted(() => ({
	signInWithPassword: vi.fn(),
	logWarn: vi.fn(),
	logError: vi.fn(),
	push: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			// No session: the password form shows.
			getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
			signInWithPassword,
		},
	}),
}));

vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		debug: vi.fn(),
		info: vi.fn(),
		warn: logWarn,
		error: logError,
	}),
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
	usePathname: () => "/login",
	useSearchParams: () => new URLSearchParams(),
}));

import LoginPage from "../page";

function renderLogin() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		createElement(
			QueryClientProvider,
			{ client: queryClient },
			createElement(LoginPage),
		),
	);
}

async function signIn() {
	renderLogin();
	await userEvent.type(
		screen.getByLabelText("Email address"),
		"owner@example.com",
	);
	await userEvent.type(screen.getByLabelText("Password"), "not-the-password");
	await userEvent.click(screen.getByTestId("login-button"));
}

describe("login: a refused sign-in", () => {
	beforeEach(() => {
		signInWithPassword.mockReset();
		logWarn.mockReset();
		logError.mockReset();
		push.mockReset();
	});

	it("logs a wrong password as a warning, not an error, and tells the person", async () => {
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: new AuthApiError(
				"Invalid login credentials",
				400,
				"invalid_credentials",
			),
		});

		await signIn();

		expect(await screen.findByTestId("auth-error")).toHaveTextContent(
			"Invalid email or password.",
		);
		expect(logWarn).toHaveBeenCalledWith("[LOGIN_REFUSED]", {
			code: "invalid_credentials",
		});
		expect(logError).not.toHaveBeenCalled();
	});

	it("logs an unconfirmed email as a warning and sends the person to confirm it", async () => {
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: new AuthApiError(
				"Email not confirmed",
				400,
				"email_not_confirmed",
			),
		});

		await signIn();

		await waitFor(() =>
			expect(push).toHaveBeenCalledWith(
				"/auth/confirm-email?email=owner%40example.com",
			),
		);
		expect(logWarn).toHaveBeenCalledWith("[LOGIN_REFUSED]", {
			code: "email_not_confirmed",
		});
		expect(logError).not.toHaveBeenCalled();
	});

	it("still reports any other refusal as an error", async () => {
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: new AuthApiError(
				"Request rate limit reached",
				429,
				"over_request_rate_limit",
			),
		});

		await signIn();

		await screen.findByTestId("auth-error");
		expect(logError).toHaveBeenCalledWith("[LOGIN_FAILED]", {
			error: "Request rate limit reached",
			code: "over_request_rate_limit",
		});
		expect(logWarn).not.toHaveBeenCalled();
	});
});
