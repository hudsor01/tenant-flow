/**
 * @vitest-environment jsdom
 *
 * /auth/confirm-email names and resends to the address the sign-up dialog
 * left in this tab, so a new account's owner never types it again.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { resend, getUser, signUp, params } = vi.hoisted(() => ({
	resend: vi.fn(),
	getUser: vi.fn(),
	signUp: vi.fn(),
	params: { value: "" },
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			resend,
			getUser,
			signUp,
			signInWithPassword: () =>
				Promise.resolve({ data: {}, error: { code: "email_not_confirmed" } }),
		},
	}),
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: vi.fn() }),
	useSearchParams: () => new URLSearchParams(params.value),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ConfirmEmailPage from "#app/auth/confirm-email/page";
import {
	readPendingConfirmationUserId,
	storePendingConfirmationEmail,
	subscribeToPendingConfirmation,
} from "#lib/auth-pending-confirmation";
import { render } from "#test/utils/test-render";

const TYPO_ID = "11111111-1111-4111-8111-111111111111";
const FIXED_ID = "22222222-2222-4222-8222-222222222222";

describe("ConfirmEmailPage address", () => {
	beforeEach(() => {
		window.sessionStorage.clear();
		params.value = "";
		resend.mockReset().mockResolvedValue({ error: null });
		getUser.mockReset().mockResolvedValue({ data: { user: null } });
	});

	it("names the address the sign-up used and resends to it", async () => {
		storePendingConfirmationEmail("jamie@example.com");
		render(<ConfirmEmailPage />);
		expect(screen.getByText("jamie@example.com")).toBeInTheDocument();
		expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Resend Email" }));
		await waitFor(() =>
			expect(resend).toHaveBeenCalledWith({
				type: "signup",
				email: "jamie@example.com",
			}),
		);
		expect(getUser).not.toHaveBeenCalled();
	});

	it("asks for the address when no sign-up left one", async () => {
		render(<ConfirmEmailPage />);
		expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
		expect(screen.getByText(/to your email address/)).toBeInTheDocument();
	});

	it("resends to the link's address but never shows it", async () => {
		storePendingConfirmationEmail("jamie@example.com");
		params.value = "email=other%40example.com";
		render(<ConfirmEmailPage />);
		expect(screen.queryByText(/@example\.com/)).not.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Resend Email" }));
		await waitFor(() =>
			expect(resend).toHaveBeenCalledWith({
				type: "signup",
				email: "other@example.com",
			}),
		);
	});
});

describe("ConfirmEmailPage when the email came back", () => {
	const statusCalls = () =>
		vi
			.mocked(fetch)
			.mock.calls.filter(([url]) =>
				String(url).endsWith("/signup-email-status"),
			)
			.map(([, init]) => JSON.parse(String(init?.body)).user_id);

	function answer(bouncedIds: string[], ok = true) {
		vi.stubGlobal(
			"fetch",
			vi.fn((url: string, init?: RequestInit) => {
				const id = url.endsWith("/signup-email-status")
					? JSON.parse(String(init?.body)).user_id
					: null;
				return Promise.resolve({
					ok,
					json: () => Promise.resolve({ bounced: bouncedIds.includes(id) }),
				});
			}),
		);
	}

	beforeEach(() => {
		window.sessionStorage.clear();
		params.value = "";
		getUser.mockReset().mockResolvedValue({ data: { user: null } });
		signUp.mockReset().mockResolvedValue({
			data: { user: { id: FIXED_ID, identities: [] }, session: null },
			error: null,
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it("says so, and waits for the corrected address after signing up again", async () => {
		answer([TYPO_ID]);
		storePendingConfirmationEmail("jamie@gmial.com", TYPO_ID);
		render(<ConfirmEmailPage />);
		const alert = await screen.findByRole("alert");
		expect(alert).toHaveTextContent(/jamie@gmial\.com came back/);
		expect(screen.queryByText("Check Your Email")).not.toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Fix my email" }));
		const form = within(await screen.findByRole("dialog"));
		const email = form.getByLabelText(/email/i);
		expect(email).toHaveValue("jamie@gmial.com");
		await userEvent.clear(email);
		await userEvent.type(email, "jamie@gmail.com");
		await userEvent.type(
			form.getByLabelText(/^password/i),
			"correct horse battery",
		);
		await userEvent.click(
			form.getByRole("button", { name: "Start free trial" }),
		);

		expect(await screen.findByText("Check Your Email")).toBeInTheDocument();
		expect(screen.getByText("jamie@gmail.com")).toBeInTheDocument();
		expect(screen.queryByText(/came back/)).not.toBeInTheDocument();
		await waitFor(() => expect(statusCalls()).toContain(FIXED_ID));
	});

	it("keeps 'check your email' when the server cannot say", async () => {
		answer([TYPO_ID], false);
		storePendingConfirmationEmail("jamie@example.com", TYPO_ID);
		render(<ConfirmEmailPage />);
		await waitFor(() => expect(statusCalls()).toEqual([TYPO_ID]));
		// Long enough for the refused answer to have changed the page.
		await expect(
			screen.findByRole("alert", {}, { timeout: 200 }),
		).rejects.toThrow();
		expect(screen.getByText("Check Your Email")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Use a different email" }),
		).toBeInTheDocument();
	});

	it("is told when a sign-up in this tab stores another address", () => {
		const told = vi.fn();
		const stop = subscribeToPendingConfirmation(told);
		storePendingConfirmationEmail("jamie@gmail.com", FIXED_ID);
		expect(told).toHaveBeenCalledTimes(1);
		expect(readPendingConfirmationUserId()).toBe(FIXED_ID);
		// An older sign-up's id never stays with a newer address.
		storePendingConfirmationEmail("sam@example.com");
		expect(readPendingConfirmationUserId()).toBeNull();
		stop();
		storePendingConfirmationEmail("jamie@gmail.com");
		expect(told).toHaveBeenCalledTimes(2);
	});

	it("asks nothing about an address taken from the link", async () => {
		answer([TYPO_ID]);
		storePendingConfirmationEmail("jamie@example.com", TYPO_ID);
		params.value = "email=other%40example.com";
		render(<ConfirmEmailPage />);
		expect(await screen.findByText("Check Your Email")).toBeInTheDocument();
		expect(statusCalls()).toEqual([]);
	});
});
