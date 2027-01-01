/**
 * PasswordSection unit tests
 *
 * Pins the cycle-2 review P3-3 contract: the password-change settings
 * surface uses the shared isLongEnoughPassword — same rule as signup, /auth/update-password, and the
 * change-password dialog.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
			updateUser: vi.fn().mockResolvedValue({ error: null }),
		},
	}),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: vi.fn().mockResolvedValue({
		id: "user-123",
		email: "owner@example.com",
	}),
}));

import { PasswordSection } from "../password-section";

function renderWithProviders() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
			mutations: { retry: false },
		},
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<PasswordSection />
			<Toaster />
		</QueryClientProvider>,
	);
}

describe("PasswordSection (cycle-2 P3-3)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("submit button is disabled until all four complexity rules pass", async () => {
		const user = userEvent.setup();
		renderWithProviders();

		const currentPassword = screen.getByLabelText("Current Password");
		const newPassword = screen.getByLabelText("New Password");
		const confirmPassword = screen.getByLabelText("Confirm New Password");
		const submit = screen.getByRole("button", { name: /Update Password/i });

		await user.type(currentPassword, "Current1!aa");

		// 11-char password (under the new 12-char minimum) — disabled
		await user.type(newPassword, "Short1!aabc");
		await user.type(confirmPassword, "Short1!aabc");
		expect(submit).toBeDisabled();

		// 12 characters of any kind: enabled
		await user.clear(newPassword);
		await user.clear(confirmPassword);
		await user.type(newPassword, "maple rivers");
		await user.type(confirmPassword, "maple rivers");
		expect(submit).not.toBeDisabled();
	});

	// S-01/S-06 (D9, D10): the three inputs were hand-styled 40px controls
	// with a focus:ring-primary/20 ring under WCAG 1.4.11's 3:1, and the show
	// password toggle a bare button with no focus style.
	it("draws the three inputs as the 44px Input, opaque ring", () => {
		renderWithProviders();
		for (const name of [
			"Current Password",
			"New Password",
			"Confirm New Password",
		]) {
			const input = screen.getByLabelText(name);
			expect(input).toHaveAttribute("data-slot", "input");
			expect(input).toHaveClass("h-11", "focus-visible:ring-ring");
			expect(input.className).not.toContain("ring-primary/20");
		}
	});

	it("shows the current password through a labelled 44px toggle", async () => {
		const user = userEvent.setup();
		renderWithProviders();
		const current = screen.getByLabelText("Current Password");
		const toggle = screen.getByRole("button", { name: "Show password" });
		expect(toggle).toHaveClass(
			"min-h-11",
			"min-w-11",
			"focus-visible:ring-[3px]",
			"focus-visible:ring-ring",
		);
		expect(current).toHaveAttribute("type", "password");
		await user.click(toggle);
		expect(current).toHaveAttribute("type", "text");
		expect(
			screen.getByRole("button", { name: "Hide password" }),
		).toBeInTheDocument();
	});

	it("new-password input has autoComplete='new-password' for password managers", () => {
		renderWithProviders();
		const newPassword = screen.getByLabelText("New Password");
		expect(newPassword).toHaveAttribute("autocomplete", "new-password");
	});

	it("helper text references the configured PASSWORD_MIN_LENGTH (12 chars)", () => {
		renderWithProviders();
		expect(screen.getByText(/At least 12 characters/)).toBeInTheDocument();
	});

	it("counts down what a short new password still needs", async () => {
		const user = userEvent.setup();
		renderWithProviders();
		await user.type(screen.getByLabelText("New Password"), "maple");
		expect(
			screen.getByText(
				"At least 12 characters, 7 to go. Avoid reusing recent passwords.",
			),
		).toBeInTheDocument();
	});
});
