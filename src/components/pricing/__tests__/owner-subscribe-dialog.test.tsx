/**
 * @vitest-environment jsdom
 *
 * The pricing page's sign-up dialog reports a new account to Meta as soon as
 * Supabase creates it (pre-campaign fix list P0-1): before the sign-in that
 * follows, which can fail with the account already made, and before
 * onComplete, which can leave for Stripe Checkout. An address that already
 * has a confirmed account comes back as a stand-in user with no identities,
 * and is not reported.
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { signUp, signInWithPassword, trackRegistration, toastError } =
	vi.hoisted(() => ({
		signUp: vi.fn(),
		signInWithPassword: vi.fn(),
		trackRegistration: vi.fn(),
		toastError: vi.fn(),
	}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { signUp, signInWithPassword } }),
}));
vi.mock("#lib/analytics/meta-pixel", () => ({ trackRegistration }));
vi.mock("#lib/analytics/track", () => ({ track: vi.fn() }));
vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: toastError },
}));

import { OwnerSubscribeDialog } from "#components/pricing/owner-subscribe-dialog";

const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const CREATED_AT = "2026-12-20T18:00:00.000Z";

function newUser(identities: unknown[]) {
	return { id: USER, created_at: CREATED_AT, identities };
}

async function signUpThroughTheDialog(onComplete = vi.fn()) {
	render(
		<OwnerSubscribeDialog
			open
			onOpenChange={vi.fn()}
			onComplete={onComplete}
			planName="Growth"
			planCta="Start free trial"
		/>,
	);
	await userEvent.type(screen.getByLabelText("First name"), "Jamie");
	await userEvent.type(screen.getByLabelText("Last name"), "Rivera");
	await userEvent.type(
		screen.getByLabelText("Work email"),
		"jamie@example.com",
	);
	await userEvent.type(screen.getByLabelText("Password"), "Str0ng!Passw0rd#1");
	await userEvent.click(
		screen.getByRole("button", { name: "Start free trial" }),
	);
	return onComplete;
}

describe("OwnerSubscribeDialog reports a new account to Meta", () => {
	beforeEach(() => {
		signUp.mockReset();
		signInWithPassword.mockReset();
		trackRegistration.mockReset();
		toastError.mockReset();
		window.localStorage.clear();
	});

	it.each([
		["allows ad measurement", () => undefined, true],
		[
			"turned it off under Your Privacy Choices",
			() => window.localStorage.setItem("tf-ad-consent", "denied"),
			false,
		],
	])(
		"saves with the account whether this browser %s",
		async (_name, arrange, allowed) => {
			// meta-capi reports a sign-up only for an account whose flag is true,
			// whoever asks it to.
			arrange();
			signUp.mockResolvedValue({
				data: {
					user: newUser([{ provider: "email" }]),
					session: { access_token: "new-owner-jwt" },
				},
				error: null,
			});
			const onComplete = await signUpThroughTheDialog();
			await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
			expect(signUp).toHaveBeenCalledWith(
				expect.objectContaining({
					options: expect.objectContaining({
						data: expect.objectContaining({ ad_measurement: allowed }),
					}),
				}),
			);
		},
	);

	it("reports a new account once, before the sign-in and before onComplete", async () => {
		signUp.mockResolvedValue({
			data: { user: newUser([{ provider: "email" }]), session: null },
			error: null,
		});
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: {
				status: 400,
				code: "email_not_confirmed",
				message: "Email not confirmed",
			},
		});
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		expect(trackRegistration).toHaveBeenCalledTimes(1);
		expect(trackRegistration).toHaveBeenCalledWith({
			userId: USER,
			createdAt: CREATED_AT,
			accessToken: null,
		});
		const reported = trackRegistration.mock.invocationCallOrder[0] ?? 0;
		expect(reported).toBeLessThan(
			signInWithPassword.mock.invocationCallOrder[0] ?? 0,
		);
		expect(reported).toBeLessThan(onComplete.mock.invocationCallOrder[0] ?? 0);
	});

	it("passes the sign-up's own session token when confirmation is off", async () => {
		signUp.mockResolvedValue({
			data: {
				user: newUser([{ provider: "email" }]),
				session: { access_token: "new-owner-jwt" },
			},
			error: null,
		});
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		expect(trackRegistration).toHaveBeenCalledWith(
			expect.objectContaining({ accessToken: "new-owner-jwt" }),
		);
		expect(signInWithPassword).not.toHaveBeenCalled();
	});

	it("still reports the account when the sign-in after it fails (a 429)", async () => {
		signUp.mockResolvedValue({
			data: { user: newUser([{ provider: "email" }]), session: null },
			error: null,
		});
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: {
				status: 429,
				code: "over_request_rate_limit",
				message: "Too many requests",
			},
		});
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() =>
			expect(toastError).toHaveBeenCalledWith(
				"Sign up failed",
				expect.anything(),
			),
		);
		expect(trackRegistration).toHaveBeenCalledTimes(1);
		expect(onComplete).not.toHaveBeenCalled();
	});

	it("does not report an address that already has an account (no identities)", async () => {
		signUp.mockResolvedValue({
			data: { user: newUser([]), session: null },
			error: null,
		});
		signInWithPassword.mockResolvedValue({
			data: { user: null, session: null },
			error: {
				status: 400,
				code: "invalid_credentials",
				message: "Invalid login credentials",
			},
		});
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		expect(trackRegistration).not.toHaveBeenCalled();
	});

	it("reports nothing when the sign-up itself fails", async () => {
		signUp.mockResolvedValue({
			data: { user: null, session: null },
			error: {
				status: 422,
				message: "Password should be at least 6 characters",
			},
		});
		await signUpThroughTheDialog();
		await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
		expect(trackRegistration).not.toHaveBeenCalled();
	});
});
