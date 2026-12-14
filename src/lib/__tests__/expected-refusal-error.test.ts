/**
 * Refusals the person caused open no Sentry issue (TENANT-FLOW-1Q,
 * 2026-12-08: two mistyped passwords on /login opened one): the Auth refusal
 * predicates, and handleMutationError, which logs them as warnings and still
 * shows the toast it showed before.
 */

import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { captureException, addBreadcrumb, logWarn, toastError } = vi.hoisted(
	() => ({
		captureException: vi.fn(),
		addBreadcrumb: vi.fn(),
		logWarn: vi.fn(),
		toastError: vi.fn(),
	}),
);

vi.mock("#lib/sentry-lazy", () => ({ captureException, addBreadcrumb }));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		debug: vi.fn(),
		info: vi.fn(),
		warn: logWarn,
		error: vi.fn(),
	}),
}));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

import {
	ExpectedRefusalError,
	isExpectedRefusal,
} from "#lib/expected-refusal-error";
import { handleMutationError } from "#lib/mutation-error-handler";
import {
	isPersonCausedAuthRefusal,
	isWrongPassword,
} from "#lib/supabase/auth-refusal";
import { expectConsole } from "#test/utils/expect-console";

const refusal = (code: string | undefined, status = 400) =>
	new AuthApiError(`refused: ${code}`, status, code);

const PERSON_CAUSED = [
	"invalid_credentials",
	"email_not_confirmed",
	"mfa_verification_failed",
	"mfa_challenge_expired",
	"weak_password",
	"same_password",
] as const;

describe("Auth refusals the person caused", () => {
	it.each(PERSON_CAUSED)("include %s", (code) => {
		expect(isPersonCausedAuthRefusal(refusal(code))).toBe(true);
		expect(isExpectedRefusal(refusal(code))).toBe(true);
	});

	it("exclude a rate limit, an outage, the network and a refusal with no code", () => {
		for (const error of [
			refusal("over_request_rate_limit", 429),
			refusal("unexpected_failure", 500),
			new AuthRetryableFetchError("Failed to fetch", 0),
			refusal(undefined),
		]) {
			expect(isPersonCausedAuthRefusal(error)).toBe(false);
			expect(isExpectedRefusal(error)).toBe(false);
		}
	});

	it("are Auth errors only: another error with the same code is not one", () => {
		const lookalike = Object.assign(new Error("x"), {
			code: "invalid_credentials",
		});
		expect(isPersonCausedAuthRefusal(lookalike)).toBe(false);
		expect(isWrongPassword(lookalike)).toBe(false);
	});

	it("name a wrong password only by invalid_credentials", () => {
		expect(isWrongPassword(refusal("invalid_credentials"))).toBe(true);
		expect(isWrongPassword(refusal("email_not_confirmed"))).toBe(false);
		expect(isWrongPassword(refusal(undefined))).toBe(false);
	});

	it("include an ExpectedRefusalError the app raises", () => {
		expect(
			isExpectedRefusal(
				new ExpectedRefusalError("Current password is incorrect"),
			),
		).toBe(true);
		expect(isExpectedRefusal(new Error("Current password is incorrect"))).toBe(
			false,
		);
	});
});

describe("handleMutationError: an expected refusal", () => {
	beforeEach(() => {
		captureException.mockReset();
		addBreadcrumb.mockReset();
		logWarn.mockReset();
		toastError.mockReset();
	});

	it("shows the app's message, logs a warning and opens no Sentry issue", () => {
		handleMutationError(
			new ExpectedRefusalError("Current password is incorrect"),
			"Change password",
		);

		expect(toastError).toHaveBeenCalledExactlyOnceWith(
			"Current password is incorrect",
		);
		expect(logWarn).toHaveBeenCalledExactlyOnceWith("Change password refused", {
			action: "change_password",
			reason: "Current password is incorrect",
		});
		expect(captureException).not.toHaveBeenCalled();
		expect(addBreadcrumb).not.toHaveBeenCalled();
	});

	it("shows Auth's refusal as before, without an issue", () => {
		handleMutationError(
			new AuthApiError(
				"Password should be at least 12 characters.",
				422,
				"weak_password",
			),
			"Update password",
		);

		expect(toastError).toHaveBeenCalledExactlyOnceWith(
			"Password should be at least 12 characters.",
		);
		expect(logWarn).toHaveBeenCalledOnce();
		expect(captureException).not.toHaveBeenCalled();
	});

	it("still captures every other error", () => {
		const consoleError = expectConsole("error");
		handleMutationError(
			new AuthApiError(
				"Request rate limit reached",
				429,
				"over_request_rate_limit",
			),
			"Change password",
		);
		expect(captureException).toHaveBeenCalledTimes(1);
		expect(addBreadcrumb).toHaveBeenCalledTimes(1);
		expect(logWarn).not.toHaveBeenCalled();
		// handleMutationError's development log for a failure.
		expect(consoleError).toHaveBeenCalledExactlyOnceWith(
			"[mutation] Change password failed",
			expect.objectContaining({ action: "change_password" }),
		);
	});
});
