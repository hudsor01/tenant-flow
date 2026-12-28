/**
 * Tests for Owner Settings Page
 * Task Group 11: Settings Implementation
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter, type UrlUpdateEvent } from "nuqs/adapters/testing";
import type { ChangeEvent, ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The global unit-setup mocks nuqs (reads -> null, writes swallowed). The tabs
// are a nuqs `?tab=` round trip (QA 2026-11-28 C-08), so restore the real
// implementation and host it under nuqs's own testing adapter.
vi.unmock("nuqs");

// Mock next/navigation
vi.mock("next/navigation", () => ({
	useSearchParams: () => ({
		get: vi.fn().mockReturnValue(null),
	}),
	useRouter: () => ({
		push: vi.fn(),
		replace: vi.fn(),
	}),
}));

// Mock Supabase client
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			getUser: vi.fn().mockResolvedValue({
				data: { user: { id: "user-123", email: "owner@example.com" } },
				error: null,
			}),
			updateUser: vi.fn().mockResolvedValue({ error: null }),
			signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
		},
		from: vi.fn().mockReturnValue({
			select: vi.fn().mockReturnValue({
				eq: vi.fn().mockReturnValue({
					single: vi.fn().mockResolvedValue({
						data: {
							first_name: "Test",
							last_name: "Owner",
							email: "owner@example.com",
							phone: "555-1234",
						},
						error: null,
					}),
					maybeSingle: vi.fn().mockResolvedValue({
						data: {
							business_name: "Test Business",
							business_type: "individual",
						},
						error: null,
					}),
					order: vi.fn().mockReturnValue({
						data: [],
						error: null,
					}),
				}),
				order: vi.fn().mockResolvedValue({
					data: [],
					error: null,
				}),
			}),
		}),
	}),
}));

// Mock preferences store
vi.mock("#providers/preferences-provider", () => ({
	usePreferencesStore: vi.fn((selector) => {
		const state = {
			themeMode: "system" as const,
			setThemeMode: vi.fn(),
		};
		return selector(state);
	}),
}));

// Mock billing hooks (subscription status and billing history). The
// stripePriceId here must match a real Stripe price in PRICING_PLANS so
// BillingSettings can resolve the plan card from #config/pricing — point at
// Growth (price_1TVTaIP3WCR53SdoqnUe1Inv).
vi.mock("#hooks/api/use-billing", () => ({
	useSubscriptionStatus: () => ({
		data: {
			subscriptionStatus: "active",
			stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
			currentPeriodEnd: "2026-06-01T00:00:00.000Z",
			stripeCustomerId: "cus_test",
			cancelAtPeriodEnd: false,
			trialEndsAt: null,
		},
		isLoading: false,
	}),
	useBillingHistory: () => ({
		data: [
			{
				id: "inv_123",
				created_at: "2024-01-15",
				amount: 4900,
				status: "succeeded",
			},
		],
		isLoading: false,
	}),
	useBillingPortalMutation: () => ({
		mutate: vi.fn(),
		isPending: false,
	}),
}));

// Mock notification settings hooks
vi.mock("#hooks/api/use-owner-notification-settings", () => ({
	useOwnerNotificationSettings: () => ({
		data: {
			email: true,
			sms: false,
			push: true,
			inApp: true,
			categories: {
				maintenance: true,
				leases: true,
				rentLate: true,
				keyDates: true,
				monthlySummary: true,
				general: true,
			},
		},
		isLoading: false,
	}),
	useUpdateOwnerNotificationSettingsMutation: () => ({
		mutate: vi.fn(),
		isPending: false,
	}),
}));

// Mock sessions hook
vi.mock("#hooks/api/use-sessions", () => ({
	useUserSessions: () => ({
		data: [
			{
				id: "session-1",
				browser: "Chrome",
				os: "macOS",
				device: "desktop",
				is_current: true,
				updated_at: "2024-01-15T10:00:00Z",
			},
			{
				id: "session-2",
				browser: "Safari",
				os: "iOS",
				device: "mobile",
				is_current: false,
				updated_at: "2024-01-14T15:30:00Z",
			},
		],
		isLoading: false,
	}),
	useRevokeSessionMutation: () => ({
		mutate: vi.fn(),
		isPending: false,
	}),
}));

// Mock MFA hooks
vi.mock("#hooks/api/use-mfa", () => ({
	useMfaStatus: () => ({
		data: { isMfaEnabled: false },
		isLoading: false,
	}),
	useMfaFactors: () => ({
		data: [],
		isLoading: false,
	}),
}));

// Mock 2FA dialogs
vi.mock("#components/auth/two-factor-setup-dialog", () => ({
	TwoFactorSetupDialog: ({ open }: { open: boolean }) =>
		open ? <div data-testid="2fa-setup-dialog">2FA Setup Dialog</div> : null,
	DisableTwoFactorDialog: ({ open }: { open: boolean }) =>
		open ? (
			<div data-testid="2fa-disable-dialog">2FA Disable Dialog</div>
		) : null,
}));

// Mock password strength component
vi.mock("#components/auth/password-strength", () => ({
	PasswordStrength: ({
		id,
		placeholder,
		value,
		onChange,
		disabled,
	}: {
		id: string;
		placeholder: string;
		value: string;
		onChange: (e: ChangeEvent<HTMLInputElement>) => void;
		disabled: boolean;
	}) => (
		<input
			id={id}
			placeholder={placeholder}
			value={value}
			onChange={onChange}
			disabled={disabled}
			data-testid="password-strength"
		/>
	),
}));

// Mock fetch for stripe-billing-portal Edge Function calls
vi.stubGlobal(
	"fetch",
	vi.fn().mockResolvedValue({
		ok: true,
		json: () => Promise.resolve({ url: "https://billing.stripe.com/session" }),
	}),
);

function createTestQueryClient() {
	return new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
			mutations: { retry: false },
		},
	});
}

function renderWithProviders(
	component: ReactElement,
	{
		searchParams = "",
		onUrlUpdate,
	}: {
		searchParams?: string;
		onUrlUpdate?: (event: UrlUpdateEvent) => void;
	} = {},
) {
	const queryClient = createTestQueryClient();

	return render(
		<NuqsTestingAdapter
			searchParams={searchParams}
			hasMemory
			{...(onUrlUpdate ? { onUrlUpdate } : {})}
		>
			<QueryClientProvider client={queryClient}>
				{component}
			</QueryClientProvider>
		</NuqsTestingAdapter>,
	);
}

describe("Settings Page", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("renders settings page with navigation tabs", async () => {
		const SettingsPage = (await import("../page")).default;

		renderWithProviders(<SettingsPage />);

		// Check page title
		expect(
			screen.getByRole("heading", { name: "Settings" }),
		).toBeInTheDocument();

		// Check navigation tabs exist (Session 11 P2 #7: semantic tablist)
		expect(screen.getByRole("tab", { name: /General/i })).toBeInTheDocument();
		expect(
			screen.getByRole("tab", { name: /Notifications/i }),
		).toBeInTheDocument();
		expect(screen.getByRole("tab", { name: /Security/i })).toBeInTheDocument();
		expect(screen.getByRole("tab", { name: /Billing/i })).toBeInTheDocument();
	});

	// QA 2026-11-28 C-08 / API-06: a tab switch is a shallow `?tab=` update (no
	// server navigation, which sometimes failed to fetch the RSC payload), one
	// history entry per switch, and an aliased deep link opens its tab.
	describe("tab state in the URL (C-08)", () => {
		it("writes ?tab= shallowly, as a history entry, on a tab click", async () => {
			const SettingsPage = (await import("../page")).default;
			const user = userEvent.setup();
			const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
			renderWithProviders(<SettingsPage />, { onUrlUpdate });

			await user.click(screen.getByRole("tab", { name: /Security/i }));

			await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
			const event = onUrlUpdate.mock.calls.at(-1)?.[0];
			expect(event?.searchParams.get("tab")).toBe("security");
			expect(event?.options.shallow).not.toBe(false);
			expect(event?.options.history).toBe("push");
			expect(
				screen
					.getByRole("tab", { name: /Security/i })
					.getAttribute("aria-selected"),
			).toBe("true");
		});

		it("opens the tab a deep link names, aliases included", async () => {
			const SettingsPage = (await import("../page")).default;
			renderWithProviders(<SettingsPage />, { searchParams: "?tab=my-data" });

			expect(
				screen
					.getByRole("tab", { name: /My Data/i })
					.getAttribute("aria-selected"),
			).toBe("true");
		});

		it("falls back to General on an unknown tab", async () => {
			const SettingsPage = (await import("../page")).default;
			renderWithProviders(<SettingsPage />, { searchParams: "?tab=nope" });

			expect(
				screen
					.getByRole("tab", { name: /General/i })
					.getAttribute("aria-selected"),
			).toBe("true");
		});
	});

	// Cycle-2 review P3-1: pin the WAI-ARIA tablist keyboard contract so
	// future refactors can't silently regress the keyboard pattern.
	describe("tablist keyboard navigation (cycle-2 P3-1)", () => {
		it("active tab has tabIndex=0; inactive tabs have tabIndex=-1 (roving)", async () => {
			const SettingsPage = (await import("../page")).default;
			renderWithProviders(<SettingsPage />);

			const generalTab = screen.getByRole("tab", { name: /General/i });
			const securityTab = screen.getByRole("tab", { name: /Security/i });
			expect(generalTab.getAttribute("tabindex")).toBe("0");
			expect(securityTab.getAttribute("tabindex")).toBe("-1");
		});

		it("ArrowDown moves focus and activates the next tab", async () => {
			const SettingsPage = (await import("../page")).default;
			const user = userEvent.setup();
			renderWithProviders(<SettingsPage />);

			const generalTab = screen.getByRole("tab", { name: /General/i });
			generalTab.focus();
			await user.keyboard("{ArrowDown}");

			const notificationsTab = screen.getByRole("tab", {
				name: /Notifications/i,
			});
			expect(notificationsTab.getAttribute("aria-selected")).toBe("true");
		});

		it("ArrowUp wraps from the first tab to the last", async () => {
			const SettingsPage = (await import("../page")).default;
			const user = userEvent.setup();
			renderWithProviders(<SettingsPage />);

			const generalTab = screen.getByRole("tab", { name: /General/i });
			generalTab.focus();
			await user.keyboard("{ArrowUp}");

			// 6 sections; "data" is last (id "My Data")
			const lastTab = screen.getByRole("tab", { name: /My Data/i });
			expect(lastTab.getAttribute("aria-selected")).toBe("true");
		});

		it("End jumps to the last tab; Home returns to the first", async () => {
			const SettingsPage = (await import("../page")).default;
			const user = userEvent.setup();
			renderWithProviders(<SettingsPage />);

			const generalTab = screen.getByRole("tab", { name: /General/i });
			generalTab.focus();
			await user.keyboard("{End}");
			expect(
				screen
					.getByRole("tab", { name: /My Data/i })
					.getAttribute("aria-selected"),
			).toBe("true");

			await user.keyboard("{Home}");
			expect(
				screen
					.getByRole("tab", { name: /General/i })
					.getAttribute("aria-selected"),
			).toBe("true");
		});
	});

	it("displays General tab content by default", async () => {
		const SettingsPage = (await import("../page")).default;

		renderWithProviders(<SettingsPage />);

		// Check for General settings header
		await waitFor(() => {
			expect(
				screen.getByRole("heading", { name: "General Settings" }),
			).toBeInTheDocument();
		});

		// Check for Contact Info section (Business Profile section removed with Stripe Connect)
		expect(screen.getByText("Contact Info")).toBeInTheDocument();
		expect(screen.getByLabelText("Contact Email")).toBeInTheDocument();
		expect(screen.getByLabelText("Phone Number")).toBeInTheDocument();

		// Check for Preferences section
		expect(screen.getByText("Preferences")).toBeInTheDocument();
		expect(screen.getByText("Theme")).toBeInTheDocument();
		// D8: Data Density was saved to localStorage and read by nothing.
		expect(screen.queryByText("Data Density")).not.toBeInTheDocument();
		expect(screen.queryByText("Timezone")).not.toBeInTheDocument();
		expect(screen.queryByText("Language")).not.toBeInTheDocument();
	});

	it("switches to Notifications tab when clicked", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Click on Notifications tab
		const notificationsTab = screen.getByRole("tab", {
			name: /Notifications/i,
		});
		await user.click(notificationsTab);

		// Check for Notification Settings content
		await waitFor(() => {
			expect(
				screen.getByRole("heading", { name: "Notification Settings" }),
			).toBeInTheDocument();
		});

		// Check for the honest notification channel — email only. SMS/push have
		// no delivery infrastructure and in-app is always-on (D-05), so those
		// toggles were removed (HONEST-01/02).
		expect(screen.getByText("Email Notifications")).toBeInTheDocument();
		expect(screen.queryByText("SMS Notifications")).toBeNull();
		expect(screen.queryByText("Push Notifications")).toBeNull();
		expect(screen.queryByText("In-App Notifications")).toBeNull();

		// Check for notification categories
		expect(screen.getByText("Notification Categories")).toBeInTheDocument();
		expect(screen.getByText("Maintenance Requests")).toBeInTheDocument();
		expect(screen.getByText("Lease Updates")).toBeInTheDocument();
		expect(screen.getByText("General Notifications")).toBeInTheDocument();
	});

	it("switches to Security tab when clicked", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Click on Security tab
		const securityTab = screen.getByRole("tab", { name: /Security/i });
		await user.click(securityTab);

		// Check for Security Settings content
		await waitFor(() => {
			expect(
				screen.getByRole("heading", { name: "Security Settings" }),
			).toBeInTheDocument();
		});

		// Check for Password section
		expect(screen.getByText("Password")).toBeInTheDocument();
		expect(screen.getByLabelText("Current Password")).toBeInTheDocument();
		expect(screen.getByLabelText("New Password")).toBeInTheDocument();
		expect(screen.getByLabelText("Confirm New Password")).toBeInTheDocument();

		// Check for 2FA section
		expect(screen.getByText("Two-Factor Authentication")).toBeInTheDocument();
		expect(screen.getByText("2FA is Not Enabled")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Enable/i })).toBeInTheDocument();

		// Check for Active Sessions section
		expect(screen.getByText("Active Sessions")).toBeInTheDocument();
	});

	it("switches to Billing tab when clicked", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Click on Billing tab
		const billingTab = screen.getByRole("tab", { name: /Billing/i });
		await user.click(billingTab);

		// Check for Billing Settings content
		await waitFor(() => {
			expect(
				screen.getByRole("heading", { name: "Billing & Subscription" }),
			).toBeInTheDocument();
		});

		// Check for Current Plan section
		expect(screen.getByText("Current Plan")).toBeInTheDocument();
		expect(screen.getByText("Growth")).toBeInTheDocument();
		expect(screen.getByText("Active")).toBeInTheDocument();

		// Check for Billing History section
		expect(screen.getByText("Billing History")).toBeInTheDocument();

		// Check for Danger Zone
		expect(screen.getByText("Danger Zone")).toBeInTheDocument();
	});

	it("displays active sessions with current session badge", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Navigate to Security tab
		const securityTab = screen.getByRole("tab", { name: /Security/i });
		await user.click(securityTab);

		await waitFor(() => {
			expect(screen.getByText("Active Sessions")).toBeInTheDocument();
		});

		// Check for current session
		expect(screen.getByText(/Chrome on macOS/)).toBeInTheDocument();
		expect(screen.getByText("Current")).toBeInTheDocument();

		// Check for other session
		expect(screen.getByText(/Safari on iOS/)).toBeInTheDocument();
	});

	it("opens 2FA setup dialog when Enable button is clicked", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Navigate to Security tab
		const securityTab = screen.getByRole("tab", { name: /Security/i });
		await user.click(securityTab);

		await waitFor(() => {
			expect(screen.getByText("Two-Factor Authentication")).toBeInTheDocument();
		});

		// Click Enable 2FA button
		const enableButton = screen.getByRole("button", { name: /Enable/i });
		await user.click(enableButton);

		// Check that dialog is shown
		await waitFor(() => {
			expect(screen.getByTestId("2fa-setup-dialog")).toBeInTheDocument();
		});
	});

	it("shows password match validation feedback", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Navigate to Security tab
		const securityTab = screen.getByRole("tab", { name: /Security/i });
		await user.click(securityTab);

		await waitFor(() => {
			expect(screen.getByLabelText("Confirm New Password")).toBeInTheDocument();
		});

		// Type in passwords
		const newPasswordInput = screen.getByTestId("password-strength");
		const confirmPasswordInput = screen.getByLabelText("Confirm New Password");

		await user.type(newPasswordInput, "Password123!");
		await user.type(confirmPasswordInput, "Different456!");

		// Check for mismatch message
		await waitFor(() => {
			expect(screen.getByText("Passwords do not match")).toBeInTheDocument();
		});
	});

	it("displays subscription information in Billing tab", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Navigate to Billing tab
		const billingTab = screen.getByRole("tab", { name: /Billing/i });
		await user.click(billingTab);

		await waitFor(() => {
			expect(screen.getByText("Growth")).toBeInTheDocument();
		});

		// Check subscription details (Growth plan: $49/mo, up to 100 units)
		expect(screen.getByText("$49")).toBeInTheDocument();
		expect(screen.getByText("/month")).toBeInTheDocument();
		expect(screen.getByText(/Up to 100 units/)).toBeInTheDocument();
	});

	it("has proper touch targets for mobile responsiveness", async () => {
		const SettingsPage = (await import("../page")).default;

		renderWithProviders(<SettingsPage />);

		// Check that navigation tabs have min-h-11 (44px touch targets)
		// Session 11 P2 #7: tabs are role="tab" inside a tablist
		const navTabs = screen.getAllByRole("tab");
		expect(navTabs.length).toBeGreaterThan(0);
		navTabs.forEach((tab) => {
			expect(tab.className).toContain("min-h-11");
		});
	});

	it("uses semantic color tokens for status badges", async () => {
		const SettingsPage = (await import("../page")).default;
		const user = userEvent.setup();

		renderWithProviders(<SettingsPage />);

		// Navigate to Billing tab
		const billingTab = screen.getByRole("tab", { name: /Billing/i });
		await user.click(billingTab);

		await waitFor(() => {
			const activeBadge = screen.getByText("Active");
			// The success state reads the success tint and its AA text companion
			expect(activeBadge).toHaveClass("bg-success/10", "text-success-text");
		});
	});
});

describe("Settings Page - Light/Dark Mode", () => {
	it("respects theme preference from preferences store", async () => {
		const SettingsPage = (await import("../page")).default;

		renderWithProviders(<SettingsPage />);

		await waitFor(() => {
			// The theme select should show the current preference
			expect(screen.getByText("Theme")).toBeInTheDocument();
		});

		// There should be at least one combobox (Select) in the settings
		const comboboxes = screen.getAllByRole("combobox");
		expect(comboboxes.length).toBeGreaterThan(0);
	});
});

describe("Settings Page - Mobile Responsiveness", () => {
	it("navigation tabs stack horizontally on mobile", async () => {
		const SettingsPage = (await import("../page")).default;

		renderWithProviders(<SettingsPage />);

		// Session 11 P2 #7 + cycle-1 review: settings nav uses
		// role="tablist" (not "navigation"); the spacing utility lives
		// on the tablist itself now that the per-tab BlurFade wrapper
		// was flattened.
		const nav = screen.getByRole("tablist");
		expect(nav).toBeInTheDocument();
		expect(nav.className).toContain("space-y-1");
	});

	it("page has proper padding for different screen sizes", async () => {
		const SettingsPage = (await import("../page")).default;

		const { container } = renderWithProviders(<SettingsPage />);

		// Check that the main container uses spacing utilities
		const mainContainer = container.querySelector(".space-y-6");
		expect(mainContainer).toBeInTheDocument();
	});
});
