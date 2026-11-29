import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GeneralSettings } from "../general-settings";

// vi.hoisted so these mocks can be referenced inside the hoisted vi.mock
// factories below (CLAUDE.md testing rule).
const h = vi.hoisted(() => ({
	usersUpdate: vi.fn(),
	authUpdateUser: vi.fn(),
	prefsUpsert: vi.fn(),
	profile: {
		current: null as { email: string; phone: string | null } | null,
	},
	toastInfo: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			updateUser: (payload: unknown) => {
				h.authUpdateUser(payload);
				return Promise.resolve({ data: {}, error: null });
			},
		},
		from: (table: string) => {
			if (table === "users") {
				return {
					update: (payload: unknown) => ({
						eq: () => {
							h.usersUpdate(payload);
							return Promise.resolve({ error: null });
						},
					}),
				};
			}
			if (table === "user_preferences") {
				return {
					upsert: (payload: unknown) => {
						h.prefsUpsert(payload);
						return Promise.resolve({ error: null });
					},
				};
			}
			throw new Error(`unexpected table ${table}`);
		},
	}),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: () => Promise.resolve({ id: "user-1" }),
}));

vi.mock("#hooks/api/use-profile", () => ({
	useProfile: () => ({ data: h.profile.current, isLoading: false }),
	profileKeys: { all: ["profile"] },
}));

vi.mock("#providers/preferences-provider", () => ({
	usePreferencesStore: (selector: (state: unknown) => unknown) =>
		selector({ themeMode: "system", setThemeMode: vi.fn() }),
}));

vi.mock("../owner-emergency-contact-section", () => ({
	OwnerEmergencyContactSection: () => null,
}));

vi.mock("sonner", () => ({
	toast: {
		info: (...args: unknown[]) => h.toastInfo(...args),
		success: (...args: unknown[]) => h.toastSuccess(...args),
		error: (...args: unknown[]) => h.toastError(...args),
		warning: vi.fn(),
	},
}));

function renderWithClient(ui: ReactElement) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
			mutations: { retry: false },
		},
	});
	return render(
		<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
	);
}

describe("GeneralSettings (FORMFIX-06)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		h.profile.current = { email: "owner@example.com", phone: "555-1000" };
	});

	// The saved timezone and language were read by nothing, so the settings
	// claimed an effect they never had (QA 2026-11-28 L-19, decision D8).
	it("offers no timezone or language setting, and writes no preferences row", async () => {
		const user = userEvent.setup();
		renderWithClient(<GeneralSettings />);
		await screen.findByLabelText("Theme");
		for (const name of ["Timezone", "Language"]) {
			expect(screen.queryByLabelText(name)).not.toBeInTheDocument();
			expect(screen.queryByText(name)).not.toBeInTheDocument();
		}
		await user.click(screen.getByRole("button", { name: /save changes/i }));
		await waitFor(() =>
			expect(h.toastInfo).toHaveBeenCalledWith("No changes to save"),
		);
		expect(h.prefsUpsert).not.toHaveBeenCalled();
	});

	// D8: Data Density was saved to localStorage and no table or list read it.
	it("offers no Data Density setting", async () => {
		renderWithClient(<GeneralSettings />);
		await screen.findByLabelText("Theme");
		expect(screen.queryByText("Data Density")).not.toBeInTheDocument();
		expect(screen.queryByLabelText(/density/i)).not.toBeInTheDocument();
	});

	// S-02: the Theme select was a hand-styled 40px control whose
	// focus:ring-primary/20 ring read under WCAG 1.4.11's 3:1.
	it("draws Theme as the 44px NativeSelect, full width, opaque ring", async () => {
		renderWithClient(<GeneralSettings />);
		const theme = await screen.findByLabelText("Theme");
		expect(theme).toHaveAttribute("data-slot", "native-select");
		expect(theme).toHaveClass("h-11", "focus-visible:ring-ring");
		expect(theme.className).not.toContain("ring-primary/20");
		expect(theme.parentElement).toHaveClass("w-full");
	});

	// S-01/S-06 (D9, D10): Contact Email and Phone were hand-styled 40px
	// inputs with the same focus:ring-primary/20 ring.
	it("draws Contact Email and Phone as the 44px Input, opaque ring", async () => {
		renderWithClient(<GeneralSettings />);
		for (const name of ["Contact Email", "Phone Number"]) {
			const input = await screen.findByLabelText(name);
			expect(input).toHaveAttribute("data-slot", "input");
			expect(input).toHaveClass("h-11", "focus-visible:ring-ring");
			expect(input.className).not.toContain("ring-primary/20");
		}
	});

	it("seeds the phone from the profile (L-20)", async () => {
		renderWithClient(<GeneralSettings />);
		const phoneInput = (await screen.findByLabelText(
			"Phone Number",
		)) as HTMLInputElement;
		await waitFor(() => expect(phoneInput.value).toBe("555-1000"));
	});

	it("shows no phone for a profile with none (L-20)", async () => {
		h.profile.current = { email: "owner@example.com", phone: null };
		renderWithClient(<GeneralSettings />);
		const emailInput = (await screen.findByLabelText(
			"Contact Email",
		)) as HTMLInputElement;
		await waitFor(() => expect(emailInput.value).toBe("owner@example.com"));
		expect(
			(screen.getByLabelText("Phone Number") as HTMLInputElement).value,
		).toBe("");
	});

	it("persists all fields: phone → users, email → Auth", async () => {
		const user = userEvent.setup();
		renderWithClient(<GeneralSettings />);

		const emailInput = (await screen.findByLabelText(
			"Contact Email",
		)) as HTMLInputElement;
		const phoneInput = screen.getByLabelText(
			"Phone Number",
		) as HTMLInputElement;
		await user.clear(emailInput);
		await user.type(emailInput, "new@example.com");
		await user.clear(phoneInput);
		await user.type(phoneInput, "555-2000");

		await user.click(screen.getByRole("button", { name: /save changes/i }));

		// Phone → `users` (email is a locked column, never written here).
		await waitFor(() => {
			expect(h.usersUpdate).toHaveBeenCalledWith({ phone: "555-2000" });
		});
		expect(h.usersUpdate).not.toHaveBeenCalledWith(
			expect.objectContaining({ email: expect.anything() }),
		);

		// Email → Supabase Auth (confirmation flow), NOT the users table.
		expect(h.authUpdateUser).toHaveBeenCalledWith({ email: "new@example.com" });

		expect(h.prefsUpsert).not.toHaveBeenCalled();
	});

	it("does not wipe email with a blank value (T-31-06-02)", async () => {
		const user = userEvent.setup();
		renderWithClient(<GeneralSettings />);

		const emailInput = (await screen.findByLabelText(
			"Contact Email",
		)) as HTMLInputElement;
		await user.clear(emailInput);

		await user.click(screen.getByRole("button", { name: /save changes/i }));

		await waitFor(() => {
			expect(h.toastInfo).toHaveBeenCalledWith("No changes to save");
		});
		// No email key sent (would have wiped the account email).
		expect(h.usersUpdate).not.toHaveBeenCalled();
		expect(h.authUpdateUser).not.toHaveBeenCalled();
	});

	it("shows 'No changes to save' when nothing changed", async () => {
		const user = userEvent.setup();
		renderWithClient(<GeneralSettings />);

		// Wait for the profile to seed the form.
		const emailInput = (await screen.findByLabelText(
			"Contact Email",
		)) as HTMLInputElement;
		await waitFor(() => expect(emailInput.value).toBe("owner@example.com"));

		await user.click(screen.getByRole("button", { name: /save changes/i }));

		await waitFor(() => {
			expect(h.toastInfo).toHaveBeenCalledWith("No changes to save");
		});
		expect(h.usersUpdate).not.toHaveBeenCalled();
		expect(h.prefsUpsert).not.toHaveBeenCalled();
	});
});
