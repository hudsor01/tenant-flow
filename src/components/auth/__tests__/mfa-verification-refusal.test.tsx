/**
 * @vitest-environment jsdom
 * A wrong two-factor code at sign-in is the person's to retry, not a fault in
 * the app (TENANT-FLOW-1Q's class, 2026-12-08): it is a warning log, and only
 * a real failure (here a rate limit) is logged as an error, which opens an
 * issue.
 */

import { AuthApiError } from "@supabase/supabase-js";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { verify, logWarn, logError, logInfo } = vi.hoisted(() => ({
	verify: vi.fn(),
	logWarn: vi.fn(),
	logError: vi.fn(),
	logInfo: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			mfa: {
				challenge: vi
					.fn()
					.mockResolvedValue({ data: { id: "challenge-1" }, error: null }),
				verify,
			},
		},
	}),
}));

vi.mock("#lib/frontend-logger", () => ({
	logger: { debug: vi.fn(), info: logInfo, warn: logWarn, error: logError },
}));

import { MfaVerificationDialog } from "../mfa-verification-dialog";

async function enterCode() {
	render(
		<MfaVerificationDialog
			open
			onOpenChange={() => {}}
			factorId="factor-1"
			onSuccess={() => {}}
			onCancel={() => {}}
		/>,
	);
	await userEvent.type(screen.getByLabelText("6-digit code"), "123456");
	await userEvent.click(screen.getByRole("button", { name: "Verify" }));
}

describe("sign-in two-factor code: a refusal", () => {
	beforeAll(() => {
		// input-otp reads the caret's position; jsdom has no layout to answer.
		if (typeof document.elementFromPoint !== "function") {
			Object.defineProperty(document, "elementFromPoint", {
				configurable: true,
				value: () => null,
			});
		}
	});

	beforeEach(() => {
		verify.mockReset();
		logWarn.mockReset();
		logError.mockReset();
	});

	it("logs a wrong code as a warning and asks for it again", async () => {
		verify.mockResolvedValue({
			data: null,
			error: new AuthApiError(
				"Invalid TOTP code entered",
				422,
				"mfa_verification_failed",
			),
		});

		await enterCode();

		expect(
			await screen.findByText("Invalid code. Please try again."),
		).toBeInTheDocument();
		expect(logWarn).toHaveBeenCalledWith(
			"MFA verification failed during login",
			expect.objectContaining({ action: "mfa_login_verify" }),
		);
		expect(logError).not.toHaveBeenCalled();
	});

	it("still logs any other failure as an error", async () => {
		verify.mockResolvedValue({
			data: null,
			error: new AuthApiError(
				"Request rate limit reached",
				429,
				"over_request_rate_limit",
			),
		});

		await enterCode();

		await screen.findByText("Invalid code. Please try again.");
		expect(logError).toHaveBeenCalledWith(
			"MFA verification failed during login",
			expect.objectContaining({ action: "mfa_login_verify" }),
		);
		expect(logWarn).not.toHaveBeenCalled();
	});
});
