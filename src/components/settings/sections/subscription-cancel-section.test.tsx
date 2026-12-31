import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeParagraphCascade } from "#test/utils/base-rule-cascade";
import { expectLabelInName } from "#test/utils/label-in-name";

const hooks = vi.hoisted(() => ({
	useSubscriptionStatus: vi.fn(),
	useCancelSubscriptionMutation: vi.fn(),
	useReactivateSubscriptionMutation: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("#hooks/api/use-billing", () => ({
	useSubscriptionStatus: hooks.useSubscriptionStatus,
}));
vi.mock("#hooks/api/use-billing-mutations", () => ({
	useCancelSubscriptionMutation: hooks.useCancelSubscriptionMutation,
	useReactivateSubscriptionMutation: hooks.useReactivateSubscriptionMutation,
}));
vi.mock("#components/settings/gdpr-data-actions", () => ({
	GdprDataActions: ({ variant }: { variant?: string }) => (
		<div data-testid="gdpr-actions" data-variant={variant}>
			<button type="button">Download My Data</button>
			<button type="button">Delete Account</button>
		</div>
	),
}));
vi.mock("sonner", () => ({
	toast: { success: hooks.toastSuccess, error: hooks.toastError },
}));

import { SubscriptionCancelSection } from "./subscription-cancel-section";

/** An idle useMutation result: the fields the section reads, as the hook returns them. */
function idleMutation() {
	return {
		mutate: vi.fn(),
		mutateAsync: vi.fn(),
		isPending: false,
		isError: false,
		isSuccess: false,
		isIdle: true,
		data: undefined,
		error: null,
		reset: vi.fn(),
		variables: undefined,
		status: "idle",
		submittedAt: 0,
		failureCount: 0,
		failureReason: null,
		context: undefined,
	};
}

type MutationStub = ReturnType<typeof idleMutation>;

function mutationMock(overrides: Partial<MutationStub> = {}): MutationStub {
	return { ...idleMutation(), ...overrides };
}

function mockActive(overrides: { cancelAtPeriodEnd?: boolean } = {}) {
	hooks.useSubscriptionStatus.mockReturnValue({
		data: {
			subscriptionStatus: "active",
			stripeCustomerId: "cus_test",
			stripePriceId: "price_test",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: overrides.cancelAtPeriodEnd ?? false,
		},
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	});
}

function mockCanceled() {
	hooks.useSubscriptionStatus.mockReturnValue({
		data: {
			subscriptionStatus: "canceled",
			stripeCustomerId: "cus_test",
			stripePriceId: "price_test",
			currentPeriodEnd: "2026-03-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		},
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	});
}

function mockTrialing(overrides: {
	stripeCustomerId?: string | null;
	currentPeriodEnd?: string | null;
	cancelAtPeriodEnd?: boolean;
}) {
	hooks.useSubscriptionStatus.mockReturnValue({
		data: {
			subscriptionStatus: "trialing",
			stripeCustomerId:
				overrides.stripeCustomerId === undefined
					? "cus_test"
					: overrides.stripeCustomerId,
			stripePriceId: "price_test",
			currentPeriodEnd:
				overrides.currentPeriodEnd === undefined
					? "2026-06-15T12:00:00Z"
					: overrides.currentPeriodEnd,
			cancelAtPeriodEnd: overrides.cancelAtPeriodEnd ?? false,
		},
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	});
}

describe("SubscriptionCancelSection", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		hooks.useCancelSubscriptionMutation.mockReturnValue(mutationMock());
		hooks.useReactivateSubscriptionMutation.mockReturnValue(mutationMock());
	});

	it("renders skeleton while subscription status is loading", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: undefined,
			isLoading: true,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		// SubscriptionCancelSection uses a raw animate-pulse div for its
		// skeleton (not the <Skeleton/> primitive), so check the class.
		expect(container.querySelector(".animate-pulse")).not.toBeNull();
	});

	it("offers nothing to cancel on the Free plan", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: {
				subscriptionStatus: "free",
				stripeCustomerId: "cus_test",
				stripePriceId: null,
				currentPeriodEnd: null,
				cancelAtPeriodEnd: false,
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		expect(container).toBeEmptyDOMElement();
	});

	it("returns null when subscriptionStatus is null (no subscription)", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: {
				subscriptionStatus: null,
				stripeCustomerId: null,
				stripePriceId: null,
				currentPeriodEnd: null,
				cancelAtPeriodEnd: false,
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("returns null when subscriptionStatus is expired (no Stripe sub to cancel)", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: {
				subscriptionStatus: "expired",
				stripeCustomerId: null,
				stripePriceId: null,
				currentPeriodEnd: null,
				cancelAtPeriodEnd: false,
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("returns null for a DB trial (trialing, no stripeCustomerId) — BILL-16", () => {
		cleanup();
		mockTrialing({ stripeCustomerId: null, currentPeriodEnd: null });
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("returns null for a trialing customer with no synced currentPeriodEnd — BILL-16", () => {
		cleanup();
		mockTrialing({ stripeCustomerId: "cus_test", currentPeriodEnd: null });
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("renders State 2 for a trialing Stripe subscriber with cancelAtPeriodEnd — BILL-09", () => {
		cleanup();
		mockTrialing({
			stripeCustomerId: "cus_test",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: true,
		});
		render(<SubscriptionCancelSection />);
		expect(screen.getByText(/subscription ends/i)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /^reactivate plan$/i }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^cancel plan$/i })).toBeNull();
		// The notice's two lines sit in a flex item: the base `p` margin put 16px
		// between them (mt-1 declares 4) and 16px under the second, inside the
		// p-4 box (66.2-39 fix round 3, G2).
		const notice = screen.getByText(/subscription ends/i).parentElement;
		const lines = [...(notice?.querySelectorAll("p") ?? [])];
		expect(lines).toHaveLength(2);
		for (const line of lines) {
			const { neutralized, baseline } = computeParagraphCascade(line);
			expect(baseline.marginBottom).toBe("16px");
			expect(neutralized.marginBottom).toBe("0px");
		}
	});

	it("renders State 1 (Cancel) for a trialing Stripe subscriber not yet scheduled to cancel", () => {
		cleanup();
		mockTrialing({
			stripeCustomerId: "cus_test",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		});
		render(<SubscriptionCancelSection />);
		expect(screen.getByText("Cancel Subscription")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /^cancel plan$/i }),
		).toBeInTheDocument();
	});

	it("returns null when subscriptionStatus is past_due", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: {
				subscriptionStatus: "past_due",
				stripeCustomerId: "cus_test",
				stripePriceId: "price_test",
				currentPeriodEnd: "2026-06-15T12:00:00Z",
				cancelAtPeriodEnd: false,
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("returns null when subscriptionStatus is unpaid", () => {
		cleanup();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: {
				subscriptionStatus: "unpaid",
				stripeCustomerId: "cus_test",
				stripePriceId: "price_test",
				currentPeriodEnd: "2026-06-15T12:00:00Z",
				cancelAtPeriodEnd: false,
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { container } = render(<SubscriptionCancelSection />);
		expect(container.firstChild).toBeNull();
	});

	it("renders State 1 (Active) when subscriptionStatus='active' and cancelAtPeriodEnd=false", () => {
		cleanup();
		mockActive();
		render(<SubscriptionCancelSection />);
		expect(screen.getByText("Cancel Subscription")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /^cancel plan$/i }),
		).toBeInTheDocument();
		expect(screen.queryByText(/subscription ends/i)).toBeNull();
		expect(screen.queryByText(/your plan ended on/i)).toBeNull();
	});

	it("clicking Cancel Plan opens AlertDialog with D2 copy", async () => {
		cleanup();
		mockActive();
		render(<SubscriptionCancelSection />);
		await userEvent.click(
			screen.getByRole("button", { name: /^cancel plan$/i }),
		);
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
		expect(screen.getByText("Cancel your subscription?")).toBeInTheDocument();
		// Description contains the formatted end date (June 15, 2026 from '2026-06-15T12:00:00Z')
		expect(
			screen.getByText(/your plan stays active until/i),
		).toBeInTheDocument();
		// Nothing deletes an owner's data when a plan ends (66.2-39 fix round 4,
		// Part 8h): the copy no longer claims a 30-day deletion.
		expect(screen.queryByText(/30 days/)).not.toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /keep my plan/i }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", {
				name: /^yes, cancel plan$/i,
			}),
		).toBeInTheDocument();
	});

	it("confirming AlertDialog fires useCancelSubscriptionMutation().mutate()", async () => {
		cleanup();
		mockActive();
		const mutate = vi.fn();
		hooks.useCancelSubscriptionMutation.mockReturnValue(
			mutationMock({ mutate }),
		);
		render(<SubscriptionCancelSection />);
		await userEvent.click(
			screen.getByRole("button", { name: /^cancel plan$/i }),
		);
		await userEvent.click(
			screen.getByRole("button", {
				name: /^yes, cancel plan$/i,
			}),
		);
		expect(mutate).toHaveBeenCalledTimes(1);
	});

	it("renders State 2 (Cancel-scheduled) when cancelAtPeriodEnd=true and status='active'", () => {
		cleanup();
		mockActive({ cancelAtPeriodEnd: true });
		render(<SubscriptionCancelSection />);
		expect(screen.getByText(/subscription ends/i)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /^reactivate plan$/i }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^cancel plan$/i })).toBeNull();
		// It said "Your data stays for 30 days after your plan ends per our
		// privacy policy"; nothing deletes it then (Part 8i).
		expect(
			screen.getByText(
				"Your properties, tenants and leases are kept after your plan ends.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText(/30 days/)).toBeNull();
	});

	it("clicking Reactivate Plan fires useReactivateSubscriptionMutation().mutate()", async () => {
		cleanup();
		mockActive({ cancelAtPeriodEnd: true });
		const mutate = vi.fn();
		hooks.useReactivateSubscriptionMutation.mockReturnValue(
			mutationMock({ mutate }),
		);
		render(<SubscriptionCancelSection />);
		await userEvent.click(
			screen.getByRole("button", { name: /^reactivate plan$/i }),
		);
		expect(mutate).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("renders State 3 (Canceled) with GdprDataActions inline", () => {
		cleanup();
		mockCanceled();
		render(<SubscriptionCancelSection />);
		expect(screen.getByText(/your plan ended on/i)).toBeInTheDocument();
		// Nothing deletes an owner's data when a plan ends (66.2-39 fix round 4,
		// Part 8i): this state said "Your data will be deleted on <date>" and
		// named a "30-day retention window".
		expect(
			screen.getByText("Your properties, tenants and leases are kept."),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Under GDPR and CCPA, you can download a copy of your data or request account deletion.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText(/deleted on|retention|30 days/i)).toBeNull();
		expect(
			screen.getByRole("link", { name: /need to come back\? view plans/i }),
		).toBeInTheDocument();
		// GdprDataActions mock mounts with data-variant="inline"
		const gdpr = screen.getByTestId("gdpr-actions");
		expect(gdpr).toHaveAttribute("data-variant", "inline");
	});

	it("mutation loading state disables confirmation button and shows Canceling... label", async () => {
		cleanup();
		mockActive();
		hooks.useCancelSubscriptionMutation.mockReturnValue(
			mutationMock({ isPending: true }),
		);
		render(<SubscriptionCancelSection />);
		await userEvent.click(
			screen.getByRole("button", { name: /^cancel plan$/i }),
		);
		const confirm = screen.getByRole("button", {
			name: /^canceling\.\.\.$/i,
		});
		expect(confirm).toBeDisabled();
		expect(confirm).toHaveTextContent(/canceling\.\.\./i);
	});

	// WCAG 2.5.3 (66.2-39 sweep 2): the three actions carried aria-labels
	// ("Cancel my subscription", "Confirm subscription cancellation",
	// "Reactivate subscription") that did not contain their visible text.
	it("names every action by its visible text", async () => {
		cleanup();
		mockActive();
		render(<SubscriptionCancelSection />);
		const cancel = screen.getByRole("button", { name: /^cancel plan$/i });
		expectLabelInName(cancel);
		await userEvent.click(cancel);
		expectLabelInName(
			screen.getByRole("button", { name: /^yes, cancel plan$/i }),
		);
		cleanup();
		mockActive({ cancelAtPeriodEnd: true });
		render(<SubscriptionCancelSection />);
		expectLabelInName(
			screen.getByRole("button", { name: /^reactivate plan$/i }),
		);
	});

	it("isError state renders neutral fallback with Retry", () => {
		cleanup();
		const refetch = vi.fn();
		hooks.useSubscriptionStatus.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch,
		});
		render(<SubscriptionCancelSection />);
		expect(
			screen.getByText(/subscription status unavailable/i),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
	});
});
