/**
 * @vitest-environment jsdom
 *
 * The pricing page's sign-up dialog reports a new account to Meta as soon as
 * Supabase creates it (pre-campaign fix list P0-1): before the sign-in that
 * follows, which can fail with the account already made, and before
 * onComplete, which can leave for Stripe Checkout. An address that already
 * has a confirmed account comes back as a stand-in user with no identities,
 * and is not reported. Where ad measurement is allowed, the dialog saves the
 * hash of a new report key with the account and hands the key itself to the
 * report, so only this browser can make the report the server believes
 * without a session token. The key is made by the real module; only
 * trackRegistration is replaced.
 */

import { createHash } from "node:crypto";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
	signUp,
	signInWithPassword,
	trackRegistration,
	toastError,
	toastSuccess,
	push,
	track,
} = vi.hoisted(() => ({
	track: vi.fn(),
	toastSuccess: vi.fn(),
	push: vi.fn(),
	signUp: vi.fn(),
	signInWithPassword: vi.fn(),
	trackRegistration: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { signUp, signInWithPassword } }),
}));
vi.mock("#lib/analytics/meta-pixel", async (importOriginal) => ({
	...(await importOriginal<typeof import("#lib/analytics/meta-pixel")>()),
	trackRegistration,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("#lib/analytics/track", () => ({ track }));
vi.mock("sonner", () => ({
	toast: { success: toastSuccess, error: toastError },
}));

import { OwnerSubscribeDialog } from "#components/pricing/owner-subscribe-dialog";
import { readPendingConfirmationEmail } from "#lib/auth-pending-confirmation";
import { PRIVACY_VERSION, TERMS_VERSION } from "#lib/legal/versions";
import { PASSWORD_HINT } from "#lib/validation/auth";

const ATTRIBUTION_STORAGE_KEY = "tf-attribution";

const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const CREATED_AT = "2026-12-20T18:00:00.000Z";
const HEX_64 = /^[0-9a-f]{64}$/;

const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");

function newUser(identities: unknown[]) {
	return { id: USER, created_at: CREATED_AT, identities };
}

/** The user metadata the dialog's one signUp call saved. */
function savedMetadata(): Record<string, unknown> {
	expect(signUp).toHaveBeenCalledTimes(1);
	return signUp.mock.calls[0]?.[0]?.options?.data ?? {};
}

/** The report key the dialog's one trackRegistration call handed over. */
function reportedKey(): unknown {
	expect(trackRegistration).toHaveBeenCalledTimes(1);
	return trackRegistration.mock.calls[0]?.[0]?.reportKey;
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
	await userEvent.type(screen.getByLabelText("Email"), "jamie@example.com");
	await userEvent.type(screen.getByLabelText("Password"), "Str0ng!Passw0rd#1");
	await userEvent.click(
		screen.getByRole("button", { name: "Start free trial" }),
	);
	return onComplete;
}

/** Supabase's answers while email confirmation is on: an account, no session. */
function confirmationOn() {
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
}

describe("OwnerSubscribeDialog reports a new account to Meta", () => {
	beforeEach(() => {
		signUp.mockReset();
		signInWithPassword.mockReset();
		trackRegistration.mockReset();
		toastError.mockReset();
		window.localStorage.clear();
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		vi.restoreAllMocks();
	});

	it("saves the hash of a new report key with the account, and hands the report the key itself", async () => {
		confirmationOn();
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		const hash = savedMetadata().meta_report_key_hash;
		const key = reportedKey();
		expect(hash).toMatch(HEX_64);
		expect(key).toMatch(HEX_64);
		expect(hash).toBe(sha256(String(key)));
	});

	it.each([
		[
			"turned measurement off under Your Privacy Choices",
			() => window.localStorage.setItem("tf-ad-consent", "denied"),
		],
		[
			"sends Global Privacy Control",
			() =>
				Object.defineProperty(navigator, "globalPrivacyControl", {
					value: true,
					configurable: true,
				}),
		],
	])("makes no report key when this browser %s", async (_name, arrange) => {
		arrange();
		confirmationOn();
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		expect(savedMetadata()).not.toHaveProperty("meta_report_key_hash");
		expect(reportedKey()).toBeNull();
	});

	it("still signs up, with no report key, where the browser cannot make one", async () => {
		// No crypto.subtle outside a secure context: the key's hash fails.
		vi.spyOn(crypto.subtle, "digest").mockRejectedValue(
			new TypeError("crypto.subtle is undefined"),
		);
		confirmationOn();
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		expect(savedMetadata()).not.toHaveProperty("meta_report_key_hash");
		expect(savedMetadata()).toHaveProperty("ad_measurement", true);
		// The versions the form links to, for legal_acceptances (LEGAL-01).
		expect(savedMetadata()).toHaveProperty("legal", {
			terms: TERMS_VERSION,
			privacy: PRIVACY_VERSION,
		});
		expect(reportedKey()).toBeNull();
		expect(toastError).not.toHaveBeenCalled();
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
			reportKey: expect.stringMatching(HEX_64),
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

describe("OwnerSubscribeDialog saves the campaign attribution with the account", () => {
	beforeEach(() => {
		signUp.mockReset();
		signInWithPassword.mockReset();
		trackRegistration.mockReset();
		toastError.mockReset();
		window.localStorage.clear();
	});

	const at = (daysAgo: number) =>
		new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();

	it("sends the first and the last touch in the sign-up's metadata", async () => {
		const first = {
			utm_source: "facebook",
			utm_medium: "paid_social",
			utm_campaign: "Launch",
			utm_term: "Landlords 25-54",
			utm_content: "Video A",
			fbclid: "IwAR0abc",
			landing_path: "/pricing",
			referrer_host: "l.facebook.com",
			at: at(12),
		};
		const last = {
			utm_source: "newsletter",
			utm_medium: "email",
			landing_path: "/blog/a-post",
			at: at(1),
		};
		window.localStorage.setItem(
			ATTRIBUTION_STORAGE_KEY,
			JSON.stringify({ first, last }),
		);
		confirmationOn();
		const onComplete = await signUpThroughTheDialog();
		await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
		const metadata = savedMetadata();
		expect(metadata.attribution).toEqual({ first, last });
		// The fields the account already saved are untouched.
		expect(metadata).toMatchObject({
			planIntent: "Growth",
			ad_measurement: true,
			meta_report_key_hash: expect.stringMatching(HEX_64),
		});
	});

	it.each([
		["has no record", () => undefined],
		[
			"holds only an expired record",
			() => {
				const old = {
					utm_source: "facebook",
					landing_path: "/pricing",
					at: at(91),
				};
				window.localStorage.setItem(
					ATTRIBUTION_STORAGE_KEY,
					JSON.stringify({ first: old, last: old }),
				);
			},
		],
		[
			"holds a record that is not JSON",
			() => window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, "{"),
		],
	])(
		"sends no attribution key when this browser %s",
		async (_name, arrange) => {
			arrange();
			confirmationOn();
			const onComplete = await signUpThroughTheDialog();
			await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
			expect(savedMetadata()).not.toHaveProperty("attribution");
			expect(savedMetadata()).toHaveProperty("planIntent", "Growth");
			expect(toastError).not.toHaveBeenCalled();
		},
	);
});

describe("OwnerSubscribeDialog takes a new account to its next step", () => {
	beforeEach(() => {
		for (const mock of [
			signUp,
			signInWithPassword,
			trackRegistration,
			toastError,
			toastSuccess,
			push,
		]) {
			mock.mockReset();
		}
		window.localStorage.clear();
		window.sessionStorage.clear();
	});

	it("opens the confirm-email page, with the address in storage and not in the page address", async () => {
		confirmationOn();
		await signUpThroughTheDialog();
		await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
		expect(push).toHaveBeenCalledWith("/auth/confirm-email");
		expect(readPendingConfirmationEmail()).toBe("jamie@example.com");
		// The sign-up is reported before the page is left.
		expect(trackRegistration.mock.invocationCallOrder[0]).toBeLessThan(
			push.mock.invocationCallOrder[0] ?? 0,
		);
		expect(toastSuccess).not.toHaveBeenCalled();
	});

	it("stays out of the way when the sign-up came with a session", async () => {
		signUp.mockResolvedValue({
			data: {
				user: newUser([{ provider: "email" }]),
				session: { access_token: "stub-token" },
			},
			error: null,
		});
		await signUpThroughTheDialog();
		await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1));
		expect(push).not.toHaveBeenCalled();
	});

	it("stays on the form when the sign-up fails", async () => {
		signUp.mockResolvedValue({
			data: { user: null, session: null },
			error: { status: 422, message: "Signups not allowed" },
		});
		await signUpThroughTheDialog();
		await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
		expect(push).not.toHaveBeenCalled();
	});
});

describe("OwnerSubscribeDialog asks for as little as it can", () => {
	it("shows an email and a password field, with the password rule before any mistake", () => {
		render(
			<OwnerSubscribeDialog open onOpenChange={vi.fn()} onComplete={vi.fn()} />,
		);
		expect(screen.getByRole("textbox")).toBe(screen.getByLabelText("Email"));
		expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
			PASSWORD_HINT,
		);
	});

	it("shows and hides what was typed, without submitting", async () => {
		render(
			<OwnerSubscribeDialog open onOpenChange={vi.fn()} onComplete={vi.fn()} />,
		);
		const password = screen.getByLabelText("Password");
		await userEvent.type(password, "rental12");
		expect(password).toHaveAttribute("type", "password");
		await userEvent.click(
			screen.getByRole("button", { name: "Show password" }),
		);
		expect(password).toHaveAttribute("type", "text");
		expect(password).toHaveValue("rental12");
		await userEvent.click(
			screen.getByRole("button", { name: "Hide password" }),
		);
		expect(password).toHaveAttribute("type", "password");
		expect(signUp).not.toHaveBeenCalled();
	});

	it("ticks off each part of the password rule as it is met", async () => {
		render(
			<OwnerSubscribeDialog open onOpenChange={vi.fn()} onComplete={vi.fn()} />,
		);
		const done = () =>
			within(screen.getByRole("list", { name: "Password rules" }))
				.getAllByRole("listitem")
				.map((item) => item.textContent)
				.filter((text) => text?.endsWith(", done"));
		expect(done()).toEqual([]);
		const password = screen.getByLabelText("Password");
		await userEvent.type(password, "rental12");
		expect(done()).toEqual(["Lowercase, done", "Number, done"]);
		await userEvent.type(password, "Home!");
		expect(done()).toHaveLength(5);
	});

	it("says once that a weak password is unfinished, until it is not", async () => {
		render(
			<OwnerSubscribeDialog
				open
				onOpenChange={vi.fn()}
				onComplete={vi.fn()}
				planCta="Start free trial"
			/>,
		);
		const message = /still needs what is not ticked/;
		await userEvent.type(screen.getByLabelText("Email"), "jamie@example.com");
		const password = screen.getByLabelText("Password");
		await userEvent.type(password, "rental12");
		expect(screen.queryByText(message)).toBeNull();
		await userEvent.click(
			screen.getByRole("button", { name: "Start free trial" }),
		);
		expect(await screen.findByText(message)).toBeInTheDocument();
		expect(signUp).not.toHaveBeenCalled();
		await userEvent.type(password, "Home!");
		expect(screen.queryByText(message)).toBeNull();
	});

	it.each([
		[undefined, false],
		["Starter", false],
		["Growth", true],
		["Max", true],
	])("plan %s: the no-card trial, and never a checkout", (planName, extra) => {
		render(
			<OwnerSubscribeDialog
				open
				onOpenChange={vi.fn()}
				onComplete={vi.fn()}
				{...(planName ? { planName } : {})}
			/>,
		);
		const dialog = screen.getByRole("dialog");
		expect(dialog).toHaveTextContent(
			"Free for 14 days, no credit card. Includes up to 10 properties and 25 units. Pick a plan only if you stay.",
		);
		expect(dialog).not.toHaveTextContent(/checkout/i);
		expect(
			dialog.textContent?.includes("extra features start when you pick"),
		).toBe(extra);
	});
});

describe("OwnerSubscribeDialog records where a visitor stops (CAMP-05)", () => {
	beforeEach(() => {
		for (const mock of [signUp, signInWithPassword, toastError, push, track])
			mock.mockReset();
		window.localStorage.clear();
		window.sessionStorage.clear();
	});

	const dialog = (open: boolean) => (
		<OwnerSubscribeDialog
			open={open}
			onOpenChange={vi.fn()}
			onComplete={vi.fn()}
			planName="Growth"
			planCta="Start free trial"
		/>
	);
	const press = () =>
		userEvent.click(screen.getByRole("button", { name: "Start free trial" }));
	/** Each event as its name and its props, without the plan all carry. */
	const recorded = () =>
		track.mock.calls.map(([event]) => {
			const { plan, ...rest } = event.props;
			expect(plan).toBe("Growth");
			return [event.name, rest];
		});

	it("records a sign-up's steps once each, and no leaving after it", async () => {
		confirmationOn();
		await signUpThroughTheDialog();
		await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
		window.dispatchEvent(new Event("pagehide"));
		expect(recorded()).toEqual([
			["signup_started", {}],
			["signup_email_typed", {}],
			["signup_password_typed", {}],
			["signup_submitted", {}],
			["signup_completed", { confirmed: false }],
		]);
	});

	it("names the password rules an attempt still needs, and what was last done on leaving", async () => {
		const { rerender } = render(dialog(true));
		await userEvent.type(screen.getByLabelText("Email"), "jamie@example.com");
		await userEvent.type(screen.getByLabelText("Password"), "rental12");
		await press();
		rerender(dialog(false));
		const missing = "12 characters,Uppercase,Symbol";
		expect(recorded().slice(3)).toEqual([
			["signup_refused", { missing }],
			["signup_closed", { step: "refused", missing }],
		]);
		expect(signUp).not.toHaveBeenCalled();
		const sent = JSON.stringify(track.mock.calls);
		expect(sent).not.toContain("jamie");
		expect(sent).not.toContain("rental12");
	});

	it("records an attempt the browser itself refuses for a malformed email", async () => {
		render(dialog(true));
		await userEvent.type(screen.getByLabelText("Email"), "jamie");
		await userEvent.type(
			screen.getByLabelText("Password"),
			"Str0ng!Passw0rd#1",
		);
		await press();
		expect(recorded().slice(3)).toEqual([
			["signup_refused", { missing: "Email" }],
		]);
	});

	it("records leaving the page once, with nothing done in the form", () => {
		const { rerender } = render(dialog(true));
		window.dispatchEvent(new Event("pagehide"));
		expect(track).toHaveBeenCalledTimes(2);
		rerender(dialog(false));
		expect(recorded()).toEqual([
			["signup_started", {}],
			["signup_closed", { step: "opened", missing: "" }],
		]);
	});

	it("starts again for a second opening", async () => {
		const { rerender } = render(dialog(true));
		await userEvent.type(screen.getByLabelText("Email"), "j");
		rerender(dialog(false));
		rerender(dialog(true));
		rerender(dialog(false));
		expect(recorded().at(-1)).toEqual([
			"signup_closed",
			{ step: "opened", missing: "" },
		]);
	});

	it.each([
		[{ code: "weak_password", message: "secret detail" }, "weak_password"],
		[{ message: "secret detail" }, "unknown"],
	])(
		"records a failed sign-up by its code, not its message",
		async (error, reason) => {
			signUp.mockResolvedValue({ data: { user: null, session: null }, error });
			await signUpThroughTheDialog();
			await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
			expect(recorded().at(-1)).toEqual(["signup_failed", { reason }]);
			expect(JSON.stringify(track.mock.calls)).not.toContain("secret detail");
		},
	);
});
