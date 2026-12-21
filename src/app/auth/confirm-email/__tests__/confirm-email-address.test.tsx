/**
 * @vitest-environment jsdom
 *
 * /auth/confirm-email names and resends to the address the sign-up dialog
 * left in this tab, so a new account's owner never types it again.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { resend, getUser, params } = vi.hoisted(() => ({
	resend: vi.fn(),
	getUser: vi.fn(),
	params: { value: "" },
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { resend, getUser } }),
}));
vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(params.value),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ConfirmEmailPage from "#app/auth/confirm-email/page";
import { storePendingConfirmationEmail } from "#lib/auth-pending-confirmation";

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
