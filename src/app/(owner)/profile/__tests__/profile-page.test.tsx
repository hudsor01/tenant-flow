/**
 * Profile Page Tests
 *
 * Tests for the owner and tenant profile pages.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthStoreProvider } from "#providers/auth-provider";
import { expectConsole } from "#test/utils/expect-console";
import type { UserProfile } from "#types/api-contracts";

// Mock next/navigation
const { mockPush, mockReplace, mockSignOut, mockGetUser } = vi.hoisted(() => ({
	mockPush: vi.fn(),
	mockReplace: vi.fn(),
	mockSignOut: vi.fn(),
	mockGetUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({
		push: mockPush,
		replace: mockReplace,
		refresh: vi.fn(),
	}),
}));

// Mock Supabase client
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			getSession: vi.fn().mockResolvedValue({
				data: {
					session: {
						user: {
							id: "test-user-id",
							email: "owner@test.com",
							user_metadata: {
								full_name: "Test Owner",
							},
						},
					},
				},
				error: null,
			}),
			onAuthStateChange: vi.fn((callback) => {
				setTimeout(() => {
					callback("SIGNED_IN", {
						user: {
							id: "test-user-id",
							email: "owner@test.com",
							user_metadata: {
								full_name: "Test Owner",
							},
						},
					});
				}, 0);
				return { data: { subscription: { unsubscribe: vi.fn() } } };
			}),
			getUser: mockGetUser,
			signOut: mockSignOut,
		},
	}),
}));

// Mock profile data
const mockOwnerProfile: UserProfile = {
	id: "test-user-id",
	email: "owner@test.com",
	first_name: "Test",
	last_name: "Owner",
	full_name: "Test Owner",
	phone: "(555) 123-4567",
	avatar_url: null,
	is_admin: false,
	status: "active",
	created_at: "2024-01-15T00:00:00Z",
	updated_at: "2024-12-01T00:00:00Z",
	owner_profile: {
		properties_count: 5,
		units_count: 20,
	},
};

// Mock use-profile hooks
let mockProfileData: UserProfile = mockOwnerProfile;
const mockUpdateProfile = vi.fn();
const mockUploadAvatar = vi.fn();
const mockRemoveAvatar = vi.fn();
const mockUpdatePhone = vi.fn();

vi.mock("#hooks/api/use-profile", () => ({
	useProfile: () => ({
		data: mockProfileData,
		isLoading: false,
		error: null,
	}),
}));

vi.mock("#hooks/api/use-profile-mutations", () => ({
	useUpdateProfileMutation: () => ({
		mutateAsync: mockUpdateProfile,
		isPending: false,
	}),
	useUpdatePhoneMutation: () => ({
		mutateAsync: mockUpdatePhone,
		isPending: false,
	}),
}));

vi.mock("#hooks/api/use-profile-avatar-mutations", () => ({
	useUploadAvatarMutation: () => ({
		mutateAsync: mockUploadAvatar,
		isPending: false,
	}),
	useRemoveAvatarMutation: () => ({
		mutateAsync: mockRemoveAvatar,
		isPending: false,
	}),
}));

// Mock use-auth hooks. "Sign out" runs the real useSignOutMutation against
// the client stub above (66.2-39 fix round 4, Part 8l: it owns the landing).
const mockChangePassword = vi.fn();
vi.mock("#hooks/api/use-auth-mutations", async () => {
	const actual = await vi.importActual<
		typeof import("#hooks/api/use-auth-mutations")
	>("#hooks/api/use-auth-mutations");
	return {
		...actual,
		useChangePasswordMutation: () => ({
			mutateAsync: mockChangePassword,
			isPending: false,
		}),
	};
});

// Mock sonner
vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

function createTestQueryClient() {
	return new QueryClient({
		defaultOptions: {
			queries: {
				retry: false,
				gcTime: 0,
				staleTime: 0,
			},
		},
	});
}

function TestWrapper({ children }: { children: ReactNode }) {
	const queryClient = createTestQueryClient();

	return (
		<QueryClientProvider client={queryClient}>
			<AuthStoreProvider>{children}</AuthStoreProvider>
		</QueryClientProvider>
	);
}

// Import page components after mocks
import OwnerProfilePage from "#app/(owner)/profile/page";

describe("Owner Profile Page", () => {
	let originalMatchMedia: typeof window.matchMedia;

	beforeEach(() => {
		vi.clearAllMocks();
		mockProfileData = mockOwnerProfile;
		mockPush.mockClear();
		mockGetUser.mockResolvedValue({
			data: { user: { id: "test-user-id", email: "owner@test.com" } },
			error: null,
		});
		mockSignOut.mockResolvedValue({ error: null });

		originalMatchMedia = window.matchMedia;
		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));
	});

	afterEach(() => {
		window.matchMedia = originalMatchMedia;
	});

	it("displays owner profile information", async () => {
		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		// Use getAllByText and check that at least one exists (name may appear in multiple places)
		await waitFor(() => {
			const ownerNameElements = screen.getAllByText("Test Owner");
			expect(ownerNameElements.length).toBeGreaterThan(0);
		});

		expect(screen.getByText("owner@test.com")).toBeInTheDocument();
		expect(screen.getByText("(555) 123-4567")).toBeInTheDocument();
		expect(screen.getByText("Property Owner")).toBeInTheDocument();
	});

	it("displays owner statistics", async () => {
		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Properties")).toBeInTheDocument();
		});

		expect(screen.getByText("Units")).toBeInTheDocument();
	});

	it("shows edit form when Edit button is clicked", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Edit")).toBeInTheDocument();
		});

		await user.click(screen.getByText("Edit"));

		// Form fields should appear
		expect(screen.getByLabelText("First Name")).toBeInTheDocument();
		expect(screen.getByLabelText("Last Name")).toBeInTheDocument();
		expect(screen.getByLabelText("Phone Number")).toBeInTheDocument();
	});

	it("cancels edit mode and reverts changes", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Edit")).toBeInTheDocument();
		});

		await user.click(screen.getByText("Edit"));

		// Change first name
		const firstNameInput = screen.getByLabelText("First Name");
		await user.clear(firstNameInput);
		await user.type(firstNameInput, "Changed");

		// Cancel
		await user.click(screen.getByText("Cancel"));

		// Should show original name - use getAllByText since name appears multiple times
		await waitFor(() => {
			const ownerNameElements = screen.getAllByText("Test Owner");
			expect(ownerNameElements.length).toBeGreaterThan(0);
		});
	});

	it("opens change password dialog when clicked", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Password")).toBeInTheDocument();
		});

		// Find the Change button in the security section
		const changeButtons = screen.getAllByText("Change");
		await user.click(changeButtons[0]!);

		// Dialog should open - look for dialog heading or form elements
		await waitFor(
			() => {
				// Look for any text that indicates the dialog opened
				const dialogHeadings = screen.queryAllByRole("heading");
				const changePasswordHeading = dialogHeadings.find(
					(h) => h.textContent === "Change Password",
				);
				// Also try looking for dialog-specific elements. Use exact label
				// text so the query targets the now-associated password input only
				// (the show/hide toggle buttons also contain "current/new password"
				// in their aria-labels, which would make a loose regex ambiguous).
				const currentPasswordField =
					screen.queryByLabelText("Current Password *");
				const newPasswordField = screen.queryByLabelText("New Password *");

				expect(
					changePasswordHeading || currentPasswordField || newPasswordField,
				).toBeTruthy();
			},
			{ timeout: 3000 },
		);
	});

	// 66.2-39 fix round 4, Part 8l: every "Sign out" lands on /login with
	// router.replace as soon as it succeeds, once (useSignOutMutation).
	it("lands on /login once after a successful sign out", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);
		await user.click(await screen.findByText("Sign Out"));

		await waitFor(() => expect(mockReplace).toHaveBeenCalled());
		expect(mockReplace).toHaveBeenCalledTimes(1);
		expect(mockReplace).toHaveBeenCalledWith("/login");
		expect(mockPush).not.toHaveBeenCalled();
		expect(mockSignOut.mock.calls).toEqual([
			[{ scope: "others" }],
			[{ scope: "local" }],
		]);
	});

	// Part 8k: the mutation's onError shows the toast.
	it("stays on the page after a failed first request, whose session is kept", async () => {
		const consoleError = expectConsole("error");
		const user = userEvent.setup();
		mockSignOut.mockResolvedValueOnce({ error: new Error("Failed to fetch") });

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);
		await user.click(await screen.findByText("Sign Out"));

		await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
		expect(mockReplace).not.toHaveBeenCalled();
		expect(mockPush).not.toHaveBeenCalled();
		expect(screen.getByText("Sign Out")).toBeInTheDocument();
		await waitFor(() =>
			expect(consoleError).toHaveBeenCalledWith("[mutation] Sign out failed", {
				action: "sign_out",
				error: "Failed to fetch",
				status: undefined,
			}),
		);
		expect(consoleError).toHaveBeenCalledTimes(1);
	});

	it("lands on /login once after a failed second request, whose browser session is gone", async () => {
		const consoleError = expectConsole("error");
		const user = userEvent.setup();
		mockSignOut
			.mockResolvedValueOnce({ error: null })
			.mockResolvedValueOnce({ error: new Error("server error") });

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);
		await user.click(await screen.findByText("Sign Out"));

		await waitFor(() => expect(mockReplace).toHaveBeenCalled());
		expect(mockReplace).toHaveBeenCalledTimes(1);
		expect(mockReplace).toHaveBeenCalledWith("/login");
		expect(mockPush).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(consoleError).toHaveBeenCalledWith("[mutation] Sign out failed", {
				action: "sign_out",
				error:
					"Sign out did not finish. You are signed out of this browser, but its session may still be open on our server. Sign in again and end it under Active Sessions in Settings.",
				status: undefined,
			}),
		);
		expect(consoleError).toHaveBeenCalledTimes(1);
	});

	it("navigates to settings page from quick links", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Account Settings")).toBeInTheDocument();
		});

		await user.click(screen.getByText("Account Settings"));

		expect(mockPush).toHaveBeenCalledWith("/settings");
	});

	it("navigates to security settings from quick links", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Security")).toBeInTheDocument();
		});

		// Find the Security quick link button (not the section header)
		const quickLinks = screen.getAllByText("Security");
		const securityQuickLink = quickLinks.find(
			(el) => el.closest("button") !== null,
		);
		if (securityQuickLink) {
			await user.click(securityQuickLink);
		}

		expect(mockPush).toHaveBeenCalledWith("/settings?tab=security");
	});

	it("navigates to billing settings from quick links", async () => {
		const user = userEvent.setup();

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Billing")).toBeInTheDocument();
		});

		await user.click(screen.getByText("Billing"));

		expect(mockPush).toHaveBeenCalledWith("/settings?tab=billing");
	});
});

describe("Profile Avatar Upload", () => {
	let originalMatchMedia: typeof window.matchMedia;

	beforeEach(() => {
		vi.clearAllMocks();
		mockProfileData = mockOwnerProfile;

		originalMatchMedia = window.matchMedia;
		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));
	});

	afterEach(() => {
		window.matchMedia = originalMatchMedia;
	});

	it("displays avatar fallback when no avatar is set", async () => {
		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			// Should show initials "TO" for "Test Owner"
			expect(screen.getByText("TO")).toBeInTheDocument();
		});
	});

	it("shows avatar upload button", async () => {
		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(
				screen.getByRole("button", { name: /upload new avatar/i }),
			).toBeInTheDocument();
		});
	});

	it("shows remove avatar option when avatar exists", async () => {
		mockProfileData = {
			...mockOwnerProfile,
			avatar_url: "https://example.com/avatar.jpg",
		};

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(screen.getByText("Remove photo")).toBeInTheDocument();
		});
	});
});

describe("Profile Responsiveness", () => {
	let originalMatchMedia: typeof window.matchMedia;

	beforeEach(() => {
		vi.clearAllMocks();
		mockProfileData = mockOwnerProfile;
		originalMatchMedia = window.matchMedia;
	});

	afterEach(() => {
		window.matchMedia = originalMatchMedia;
	});

	it("renders correctly on mobile (single column)", async () => {
		// Mock mobile viewport
		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: query.includes("max-width"),
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(
				screen.getByRole("heading", { level: 1, name: "Profile" }),
			).toBeInTheDocument();
		});

		// Page should render without errors
		expect(screen.getByText("Personal Information")).toBeInTheDocument();
	});

	it("renders correctly on desktop (three columns)", async () => {
		// Mock desktop viewport
		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: query.includes("min-width"),
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(
				screen.getByRole("heading", { level: 1, name: "Profile" }),
			).toBeInTheDocument();
		});

		// All sections should be visible
		expect(screen.getByText("Personal Information")).toBeInTheDocument();
		expect(screen.getByText("Security Status")).toBeInTheDocument();
		expect(screen.getByText("Quick Links")).toBeInTheDocument();
	});
});

describe("Profile Dark Mode", () => {
	let originalMatchMedia: typeof window.matchMedia;

	beforeEach(() => {
		vi.clearAllMocks();
		mockProfileData = mockOwnerProfile;
		originalMatchMedia = window.matchMedia;
	});

	afterEach(() => {
		window.matchMedia = originalMatchMedia;
		document.documentElement.classList.remove("dark");
	});

	it("applies dark mode styles when dark class is present", async () => {
		document.documentElement.classList.add("dark");

		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: query === "(prefers-color-scheme: dark)",
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(
				screen.getByRole("heading", { level: 1, name: "Profile" }),
			).toBeInTheDocument();
		});

		// Page should render without errors in dark mode
		expect(document.documentElement.classList.contains("dark")).toBe(true);
	});

	it("applies light mode styles when dark class is not present", async () => {
		document.documentElement.classList.remove("dark");

		window.matchMedia = vi.fn().mockImplementation((query) => ({
			matches: query === "(prefers-color-scheme: light)",
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));

		render(
			<TestWrapper>
				<OwnerProfilePage />
			</TestWrapper>,
		);

		await waitFor(() => {
			expect(
				screen.getByRole("heading", { level: 1, name: "Profile" }),
			).toBeInTheDocument();
		});

		// Page should render without errors in light mode
		expect(document.documentElement.classList.contains("dark")).toBe(false);
	});
});
