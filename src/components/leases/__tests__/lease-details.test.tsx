/**
 * @vitest-environment jsdom
 * LeaseDetails Component Tests
 *
 * Tests the enhanced lease detail view including:
 * - Timeline rendering with events
 * - Status badges and expiring badges
 * - Tabbed content (Details, Ledger, Timeline, Terms)
 * - Responsive layout
 * - Loading and error states
 * - A deleted lease: its page, and focus on its way back when a lease the
 *   page showed live is deleted
 */

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import { render } from "#test/utils/test-render";
import { LeaseDetails } from "../detail/lease-details.client";

// The detail carries its tenant and its unit (no property: the heading
// reads "Unit 101").
const mockLease: LeaseDetailRow = {
	id: "lease-test-123",
	unit_id: "unit-101",
	primary_tenant_id: "tenant-123",
	owner_user_id: "owner-123",
	start_date: "2024-01-01",
	end_date: "2024-12-31",
	rent_amount: 2500,
	rent_currency: "USD",
	security_deposit: 5000,
	lease_status: "active",
	payment_day: 1,
	grace_period_days: 3,
	ledger_start_date: null,
	late_fee_amount: 50,
	late_fee_days: 5,
	created_at: "2023-12-15T00:00:00Z",
	updated_at: "2024-06-01T00:00:00Z",
	owner_signature_user_agent: null,
	tenant_signature_user_agent: null,
	tenant_signature_name: null,
	owner_signature_consent_at: null,
	tenant_signature_consent_at: null,
	signed_document_path: null,
	signed_document_hash: null,
	signed_lease_emailed_at: null,
	landlord_notice_address: null,
	immediate_family_members: null,
	owner_signed_at: "2023-12-20T10:00:00Z",
	owner_signature_ip: null,
	owner_signature_method: "in_app",
	tenant_signed_at: "2023-12-22T14:00:00Z",
	tenant_signature_ip: null,
	tenant_signature_method: "in_app",
	sent_for_signature_at: "2023-12-18T09:00:00Z",
	max_occupants: 4,
	pets_allowed: true,
	pet_deposit: 250,
	pet_rent: 25,
	utilities_included: ["water", "trash"],
	tenant_responsible_utilities: ["electricity", "gas"],
	property_rules: null,
	property_built_before_1978: true,
	lead_paint_disclosure_acknowledged: true,
	governing_state: "TX",
	tenant: {
		id: "tenant-123",
		name: null,
		first_name: "John",
		last_name: "Doe",
		email: "john.doe@example.com",
	},
	unit: {
		id: "unit-101",
		property_id: "prop-123",
		unit_number: "101",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 900,
		property: null,
	},
};

/** A UUID route id: the ledger query's own gate accepts only one. */
const LEASE_UUID = "4f1c2a9e-8b7d-4e6f-9a3b-2c1d0e9f8a7b";

/** A cash receipt dated March `day`, 2026. */
function receipt(day: number) {
	return {
		id: `receipt-${day}`,
		kind: "receipt" as const,
		type: "receipt",
		amount: 100,
		entryDate: `2026-03-${String(day).padStart(2, "0")}`,
		dueDate: null,
		lateAfter: null,
		reversesId: null,
		chargeId: null,
		receiptsSum: 0,
		description: null,
		method: null,
	};
}

/** Run `fn` with mockLease tracking rent from Feb 1, 2026. */
async function withTrackedLease(fn: () => Promise<void>): Promise<void> {
	const original = mockLease.ledger_start_date;
	mockLease.ledger_start_date = "2026-02-01";
	try {
		await fn();
	} finally {
		mockLease.ledger_start_date = original;
	}
}

/** Render the lease and open its Timeline tab. */
async function openTimeline(id: string): Promise<void> {
	const user = userEvent.setup();
	render(<LeaseDetails id={id} />);
	await user.click(await screen.findByRole("tab", { name: /timeline/i }));
	await screen.findByText("Lease History");
}

/**
 * What the mocked useQuery returns per key: the lease detail, its lifecycle
 * history (["leases", "detail", id, "history"]) and its rent-ledger entries
 * (["rent-ledger", id, "entries"]). Each test may override the history and
 * ledger results; beforeEach resets them to loaded and empty.
 */
const queryState = vi.hoisted(() => {
	const loaded = (data: unknown) => ({
		data,
		isPending: false,
		isLoading: false,
		isError: false,
		error: null,
	});
	return {
		loaded,
		history: loaded([]) as Record<string, unknown>,
		ledger: loaded([]) as Record<string, unknown>,
	};
});

// The tabs live in `?tab=` (66.5 D-10a). The global nuqs mock swallows
// writes, so a tab click would select nothing: here the param is the
// component's own state, starting at the parser's default, as an empty URL.
vi.mock("nuqs", async () => {
	const actual = await vi.importActual<typeof import("nuqs")>("nuqs");
	const { useState } = await vi.importActual<typeof import("react")>("react");
	return {
		...actual,
		useQueryState: (_key: string, parser: { defaultValue?: unknown }) => {
			const [value, setValue] = useState<unknown>(parser.defaultValue ?? null);
			const write = async (next: unknown) => {
				setValue(next ?? parser.defaultValue ?? null);
				return new URLSearchParams();
			};
			return [value, write];
		},
	};
});

vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual("@tanstack/react-query");
	return {
		...actual,
		useQuery: vi.fn((options) => {
			const queryKey: readonly unknown[] = options.queryKey || [];

			if (queryKey[0] === "leases" && queryKey.at(-1) === "history") {
				return queryState.history;
			}

			if (queryKey[0] === "rent-ledger" && queryKey.at(-1) === "entries") {
				return queryState.ledger;
			}

			if (queryKey[0] === "leases" && queryKey[1] === "detail") {
				return queryState.loaded(mockLease);
			}

			// Default
			return {
				data: null,
				isLoading: false,
				isError: false,
			};
		}),
	};
});

vi.mock("#hooks/api/use-lease", () => ({
	leaseQueries: {
		all: () => ["leases"],
		lists: () => ["leases", "list"],
		list: () => ({ queryKey: ["leases", "list"] }),
		detail: (id: string) => ({ queryKey: ["leases", "detail", id] }),
	},
	useCancelSignatureRequestMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
	useSignedDocumentUrl: () => ({
		data: null,
		isLoading: false,
		error: null,
	}),
	// A draft's or pending lease's sidebar reads its signature status.
	useLeaseSignatureStatus: () => ({
		data: null,
		isLoading: false,
		error: null,
	}),
}));

// Mock use-tenant to provide tenantQueries (needed by use-lease)
vi.mock("#hooks/api/use-tenant", () => ({
	tenantQueries: {
		all: () => ["tenants"],
		lists: () => ["tenants", "list"],
		list: () => ({ queryKey: ["tenants", "list"] }),
		detail: (id: string) => ({ queryKey: ["tenants", "detail", id] }),
	},
}));

const { signedOnPaper } = vi.hoisted(() => ({
	signedOnPaper: { mutateAsync: vi.fn(), isPending: false },
}));
vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => signedOnPaper,
	useDeleteLeaseMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
		dismiss: vi.fn(),
	},
}));

describe("LeaseDetails", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		queryState.history = queryState.loaded([]);
		queryState.ledger = queryState.loaded([]);
	});

	describe("A deleted lease", () => {
		test("says it was deleted and offers the way back, not the lease", async () => {
			const original = mockLease.lease_status;
			mockLease.lease_status = "inactive";
			try {
				render(<LeaseDetails id="lease-test-123" />);

				expect(
					await screen.findByText("This lease was deleted"),
				).toBeInTheDocument();
				const back = screen.getByRole("link", { name: "Back to Leases" });
				expect(back).toHaveAttribute("href", "/leases");
				expect(screen.queryByRole("tab")).toBeNull();
				// Opened on the deleted lease (a bookmark, an old link): nothing
				// the owner was using went away, so focus stays put.
				expect(back).not.toHaveFocus();
			} finally {
				mockLease.lease_status = original;
			}
		});

		// 66.5 review cycle 6: when the page swapped to this (the late notice
		// dialog's lease_not_found now refreshes the lease), the control that
		// held focus went with the live page, and focus fell to <body>.
		test("moves focus to the way back when a lease it showed live is deleted", async () => {
			const original = mockLease.lease_status;
			try {
				const { rerender } = render(<LeaseDetails id="lease-test-123" />);
				expect(
					await screen.findByRole("tab", { name: /details/i }),
				).toBeInTheDocument();

				mockLease.lease_status = "inactive";
				rerender(<LeaseDetails id="lease-test-123" />);

				const back = await screen.findByRole("link", {
					name: "Back to Leases",
				});
				await waitFor(() => expect(back).toHaveFocus());
			} finally {
				mockLease.lease_status = original;
			}
		});
	});

	describe("Rendering", () => {
		// The heading names the lease by its unit (the mock embeds no property),
		// never by its id ("Lease #lease-te", 66.2-39 part P).
		test("names the lease by its unit in the header, not its id", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
					"Unit 101",
				);
			});
			expect(screen.queryByText(/Lease #/)).not.toBeInTheDocument();
		});

		test("renders status badge for active lease", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByText("Active")).toBeInTheDocument();
			});
		});

		test("renders key metrics cards", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByText("Monthly Rent")).toBeInTheDocument();
				expect(screen.getByText("Security Deposit")).toBeInTheDocument();
				expect(screen.getByText("Payment Day")).toBeInTheDocument();
				expect(screen.getByText("Grace Period")).toBeInTheDocument();
			});
		});

		test("renders rent amount correctly formatted", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				// Whole-dollar lease money prints without cents (QA 2026-11-29 F30)
				const rentElements = screen.getAllByText("$2,500");
				expect(rentElements.length).toBeGreaterThan(0);
			});
		});
	});

	describe("Tabs", () => {
		test("renders all three tabs", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /details/i }),
				).toBeInTheDocument();
				expect(
					screen.getByRole("tab", { name: /timeline/i }),
				).toBeInTheDocument();
				expect(screen.getByRole("tab", { name: /terms/i })).toBeInTheDocument();
			});
		});

		test("Details tab is selected by default", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				const detailsTab = screen.getByRole("tab", { name: /details/i });
				expect(detailsTab).toHaveAttribute("data-state", "active");
			});
		});

		test("can switch to Timeline tab", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /timeline/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /timeline/i }));

			await waitFor(() => {
				expect(screen.getByText("Lease History")).toBeInTheDocument();
			});
		});

		test("can switch to Terms tab", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByRole("tab", { name: /terms/i })).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /terms/i }));

			await waitFor(() => {
				expect(screen.getByText("Lease Terms")).toBeInTheDocument();
			});
		});
	});

	describe("Timeline Events", () => {
		test("shows lease created event", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /timeline/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /timeline/i }));

			await waitFor(() => {
				expect(screen.getByText("Lease Created")).toBeInTheDocument();
			});
		});

		test("shows signature events", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /timeline/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /timeline/i }));

			await waitFor(() => {
				expect(screen.getByText("Owner Signed")).toBeInTheDocument();
				expect(screen.getByText("Tenant Signed")).toBeInTheDocument();
			});
		});

		test("shows lease activated event for active lease", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /timeline/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /timeline/i }));

			// Active with both signatures and no activation row: the signature
			// fallback, exactly once.
			await waitFor(() => {
				expect(screen.getAllByText("Lease Activated")).toHaveLength(1);
			});
		});

		test("keeps every other event and notes a history load failure", async () => {
			queryState.history = {
				...queryState.loaded(undefined),
				isError: true,
				error: new Error("activity read failed"),
			};
			await openTimeline(LEASE_UUID);

			expect(screen.getByText("Lease Created")).toBeInTheDocument();
			expect(screen.getByText("Owner Signed")).toBeInTheDocument();
			expect(
				screen.getByText(
					"Couldn't load this lease's status history. Refresh to try again.",
				),
			).toBeInTheDocument();
		});

		test("shows three skeleton rows, not a partial list, while the history loads", async () => {
			queryState.history = {
				...queryState.loaded(undefined),
				isPending: true,
				isLoading: true,
			};
			await openTimeline(LEASE_UUID);

			const panel = screen.getByRole("tabpanel");
			expect(panel.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(9);
			expect(
				within(panel).queryByText("Lease Created"),
			).not.toBeInTheDocument();
		});

		test("lists the lease's own events when the history query is disabled or paused", async () => {
			// A disabled or offline-paused query stays pending without fetching;
			// the tab must not wait on it forever.
			queryState.history = {
				...queryState.loaded(undefined),
				isPending: true,
				isLoading: false,
			};
			await openTimeline(LEASE_UUID);

			const panel = screen.getByRole("tabpanel");
			expect(panel.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
			expect(within(panel).getByText("Lease Created")).toBeInTheDocument();
		});

		test("waits for the ledger of a tracked lease before listing events", async () => {
			queryState.ledger = {
				...queryState.loaded(undefined),
				isPending: true,
				isLoading: true,
			};
			await withTrackedLease(() => openTimeline(LEASE_UUID));

			const panel = screen.getByRole("tabpanel");
			expect(panel.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(9);
			expect(
				within(panel).queryByText("Lease Created"),
			).not.toBeInTheDocument();
		});

		test("caps a tracked lease's ledger events at 20 and points at the Ledger tab", async () => {
			queryState.ledger = queryState.loaded(
				Array.from({ length: 25 }, (_, index) => receipt(index + 1)),
			);
			await withTrackedLease(() => openTimeline(LEASE_UUID));

			expect(screen.getAllByText("Payment Received")).toHaveLength(20);
			expect(
				screen.getByText(
					"Showing the 20 most recent ledger events. The Ledger tab lists every entry.",
				),
			).toBeInTheDocument();
		});

		test("keeps the lease events and notes a ledger load failure", async () => {
			queryState.ledger = {
				...queryState.loaded(undefined),
				isError: true,
				error: new Error("ledger read failed"),
			};
			await withTrackedLease(() => openTimeline(LEASE_UUID));

			expect(screen.getByText("Lease Created")).toBeInTheDocument();
			expect(screen.getByText("Rent Tracking Started")).toBeInTheDocument();
			expect(
				screen.getByText(
					"Couldn't load the ledger entries. Refresh to try again.",
				),
			).toBeInTheDocument();
			expect(screen.queryByText("Payment Received")).not.toBeInTheDocument();
		});
	});

	describe("Terms Tab", () => {
		test("shows financial terms section", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await user.click(screen.getByRole("tab", { name: /terms/i }));

			await waitFor(() => {
				expect(screen.getByText("Financial Terms")).toBeInTheDocument();
				expect(screen.getByText("Late Fee")).toBeInTheDocument();
			});
		});

		test("shows property rules when present", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await user.click(screen.getByRole("tab", { name: /terms/i }));

			await waitFor(() => {
				expect(screen.getByText("Property Rules")).toBeInTheDocument();
				expect(screen.getByText("Max Occupants")).toBeInTheDocument();
				expect(screen.getByText("Pets")).toBeInTheDocument();
			});
		});

		test("shows utilities section when utilities defined", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await user.click(screen.getByRole("tab", { name: /terms/i }));

			await waitFor(() => {
				expect(screen.getByText("Utilities")).toBeInTheDocument();
				expect(screen.getByText("Included in Rent")).toBeInTheDocument();
				expect(screen.getByText("Tenant Responsible")).toBeInTheDocument();
			});
		});

		test("shows lead paint disclosure for pre-1978 properties", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await user.click(screen.getByRole("tab", { name: /terms/i }));

			await waitFor(() => {
				expect(screen.getByText("Lead Paint Disclosure")).toBeInTheDocument();
			});
		});
	});

	describe("Details Tab", () => {
		test("shows tenant information", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByText("John Doe")).toBeInTheDocument();
				expect(screen.getByText("john.doe@example.com")).toBeInTheDocument();
			});
		});

		test("shows unit information", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					within(screen.getByRole("tabpanel")).getByText("Unit 101"),
				).toBeInTheDocument();
			});
		});
	});

	describe("Quick Actions", () => {
		test("renders quick actions card for active lease", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(screen.getByText("Quick Actions")).toBeInTheDocument();
			});
		});

		test("shows maintenance link for active lease", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("link", { name: /maintenance requests/i }),
				).toBeInTheDocument();
			});
			expect(
				screen.queryByRole("link", { name: /view payments/i }),
			).not.toBeInTheDocument();
		});

		test("shows tenant profile link", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("link", { name: /view tenant profile/i }),
				).toBeInTheDocument();
			});
		});

		test("shows unit link to the unit edit route when unit exists", async () => {
			// DASH-11: the affordance is relabeled "View Unit" and points at the
			// real per-unit route /units/[id]/edit (the old
			// /properties/[id]/units/[unitId] route never existed and 404'd).
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				const unitLink = screen.getByRole("link", { name: /view unit/i });
				expect(unitLink).toHaveAttribute("href", "/units/unit-101/edit");
			});
		});
	});

	describe("Edit Button", () => {
		test("links a signed lease to its edit form", async () => {
			// mockLease is signed (tenant_signed_at set) → its money terms are
			// locked, which the edit form shows disabled; its pets, utilities and
			// rules stay editable there (QA 2026-11-29 F35: the Edit affordance
			// was a disabled button, so none of them could change).
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("link", { name: "Edit Lease" }),
				).toHaveAttribute("href", "/leases/lease-test-123/edit");
			});
		});

		test("renders an edit link for an unsigned (not-yet-signed) lease", async () => {
			// Keep the lease active but clear tenant_signed_at → terms unlocked, so
			// the Edit affordance is a working link to the edit route.
			const originalTenantSignedAt = mockLease.tenant_signed_at;
			mockLease.tenant_signed_at = null;
			try {
				render(<LeaseDetails id="lease-test-123" />);

				await waitFor(() => {
					const editLink = screen.getByRole("link", { name: /edit lease/i });
					expect(editLink).toHaveAttribute(
						"href",
						"/leases/lease-test-123/edit",
					);
				});
			} finally {
				mockLease.tenant_signed_at = originalTenantSignedAt;
			}
		});
	});

	describe("Accessibility", () => {
		test("tabs are keyboard navigable", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /details/i }),
				).toBeInTheDocument();
			});

			// Tab to focus on tabs
			const detailsTab = screen.getByRole("tab", { name: /details/i });
			await user.click(detailsTab);

			// Tab order is Details, Ledger, Timeline, Terms (Phase 55 mounted the
			// per-lease rent ledger between Details and Timeline).
			await user.keyboard("{ArrowRight}");

			await waitFor(() => {
				expect(screen.getByRole("tab", { name: /ledger/i })).toHaveFocus();
			});

			await user.keyboard("{ArrowRight}");

			await waitFor(() => {
				expect(screen.getByRole("tab", { name: /timeline/i })).toHaveFocus();
			});
		});

		test("the ledger tab shows the start-tracking empty state for an untracked lease", async () => {
			const user = userEvent.setup();
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				expect(
					screen.getByRole("tab", { name: /ledger/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("tab", { name: /ledger/i }));

			// mockLease.ledger_start_date is null, so D-04 requires the empty state
			// rather than an all-zero ledger.
			expect(await screen.findByText("No rent ledger yet")).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Start tracking rent" }),
			).toBeInTheDocument();
		});

		test("links have accessible text", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			await waitFor(() => {
				// All links should have discernible text
				const links = screen.getAllByRole("link");
				for (const link of links) {
					expect(link).toHaveAccessibleName();
				}
			});
		});
	});

	describe("Documents (dashboard audit 2026-12-12)", () => {
		test("files a new upload as Lease by default", async () => {
			render(<LeaseDetails id="lease-test-123" />);

			expect(
				await screen.findByRole("combobox", {
					name: "Category for next upload",
				}),
			).toHaveTextContent("Lease");
		});

		test("Signed on paper's Upload signed copy opens this page's Documents picker", async () => {
			const original = mockLease.lease_status;
			mockLease.lease_status = "draft";
			signedOnPaper.mutateAsync.mockReset().mockResolvedValue({});
			try {
				const user = userEvent.setup();
				vi.mocked(toast.success).mockClear();
				render(<LeaseDetails id="lease-test-123" />);
				const input = await screen.findByLabelText("Upload lease documents");
				const click = vi.spyOn(input, "click");

				await user.click(
					screen.getByRole("button", { name: "Signed on paper" }),
				);
				await user.click(
					await screen.findByRole("button", { name: "Mark as signed" }),
				);
				// The result is a toast (UX-4); its action is the upload.
				await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
				const [message, options] = vi.mocked(toast.success).mock.calls[0] ?? [];
				expect(message).toBe("Lease marked as signed");
				const action = options?.action;
				if (!action || typeof action !== "object" || !("onClick" in action)) {
					throw new Error("the toast carries no action");
				}
				expect(click).not.toHaveBeenCalled();
				render(
					<button type="button" onClick={action.onClick}>
						{action.label}
					</button>,
				);
				await user.click(
					await screen.findByRole("button", { name: "Upload signed copy" }),
				);

				expect(click).toHaveBeenCalledTimes(1);
			} finally {
				mockLease.lease_status = original;
			}
		});
	});
});
