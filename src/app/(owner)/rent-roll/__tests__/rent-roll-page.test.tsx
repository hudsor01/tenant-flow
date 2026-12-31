/**
 * 66.5 ROLL-01, ROLL-04, UI-SPEC S1 and its States Matrix (D-06..D-10,
 * UI-01..UI-03, UI-11, UI-12): the /rent-roll page.
 *
 * Pins the header, the totals strip and its note, the month in `?month=`
 * (what is queried, what a pick writes and how, what a malformed, future or
 * before-the-floor value does), the zero-tracked callout with no money figure
 * anywhere, the no-units and error states, the two exports (the month
 * shown, jsPDF loaded only on click) and the late rows' Send late notice
 * (UI-10, D-17, ROLL-03): only a late row offers it, it opens the late
 * notice dialog for that row's lease, and the dialog's returnFocusTo is the
 * table card's heading, which outlives the row (UI-SPEC S6 Focus).
 *
 * nuqs is replaced by an in-memory URL that records each write's history
 * mode, so a write re-renders the page with the new value, as the real
 * adapter does. The roll's query leaf is replaced by one that answers from
 * `mocks.fetchRoll(month, today)`.
 */

import {
	keepPreviousData,
	QueryClient,
	QueryClientProvider,
	queryOptions,
} from "@tanstack/react-query";
import type { VirtualItem } from "@tanstack/react-virtual";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RefObject } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RentRollPage from "#app/(owner)/rent-roll/page";
import {
	LATE_LEASE_ID,
	MAPLE_COURT,
	OAK_LEASE_ID,
	OAK_ROW,
	rentRollFixture,
	trackedRow,
	UNTRACKED_LEASE_ID,
	untrackedOnlyRoll,
	untrackedRow,
	vacantRow,
} from "#components/rent-roll/__tests__/rent-roll-fixture";
import {
	buildRentRollCsv,
	buildRentRollReport,
} from "#components/rent-roll/rent-roll-export";
import {
	type RentRoll,
	rentRollKeys,
	type UpcomingLedger,
} from "#hooks/api/query-keys/rent-roll-keys";
import { formatLocalYmd } from "#lib/formatters/date";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";

const mocks = vi.hoisted(() => {
	const url = new Map<string, string>();
	const listeners = new Set<() => void>();
	return {
		today: "2026-12-14",
		url,
		listeners,
		writes: [] as Array<{
			key: string;
			value: string | null;
			history: string;
		}>,
		notify: () => {
			for (const listener of listeners) listener();
		},
		fetchRoll: vi.fn<(month: string, today: string) => Promise<RentRoll>>(),
		fetchUpcoming: vi.fn<(today: string) => Promise<UpcomingLedger[]>>(),
		/** The returnFocusTo the page last gave the dialog. */
		returnFocusTo: null as RefObject<HTMLElement | null> | null,
		downloadBlob: vi.fn(),
		pdfModuleLoaded: vi.fn(),
		generatePdfBlob: vi.fn(),
		toastError: vi.fn(),
		markPaid: vi.fn(),
		startTracking: vi.fn(),
	};
});

const TODAY = mocks.today;

vi.mock("nuqs", async () => {
	const actual = await vi.importActual<typeof import("nuqs")>("nuqs");
	const { useSyncExternalStore } =
		await vi.importActual<typeof import("react")>("react");
	type Parser = {
		parse: (value: string) => unknown;
		history?: string;
	};
	const subscribe = (listener: () => void) => {
		mocks.listeners.add(listener);
		return () => mocks.listeners.delete(listener);
	};
	return {
		...actual,
		useQueryState: (key: string, parser: Parser) => {
			const raw = useSyncExternalStore(
				subscribe,
				() => mocks.url.get(key) ?? null,
			);
			const value = raw === null ? null : parser.parse(raw);
			const setValue = async (
				next: string | null,
				options?: { history?: string },
			) => {
				mocks.writes.push({
					key,
					value: next,
					// A call's own option wins over the parser's, as in nuqs.
					history: options?.history ?? parser.history ?? "replace",
				});
				if (next === null) mocks.url.delete(key);
				else mocks.url.set(key, next);
				mocks.notify();
				return new URLSearchParams();
			};
			return [value, setValue];
		},
	};
});

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => mocks.today,
}));

vi.mock("#hooks/api/query-keys/rent-roll-keys", async () => {
	const actual = await vi.importActual<
		typeof import("#hooks/api/query-keys/rent-roll-keys")
	>("#hooks/api/query-keys/rent-roll-keys");
	return {
		...actual,
		rentRollQueries: {
			month: (month: string, today: string) =>
				queryOptions({
					queryKey: actual.rentRollKeys.month(month, today),
					queryFn: () => mocks.fetchRoll(month, today),
				}),
			upcomingLedgers: (today: string) =>
				queryOptions({
					queryKey: actual.rentRollKeys.upcomingLedgers(today),
					queryFn: () => mocks.fetchUpcoming(today),
				}),
		},
	};
});

// The runs themselves are pinned with the hooks and the mutation options.
vi.mock("#hooks/api/use-rent-ledger", () => ({
	useMarkMonthPaidBulkMutation: () => ({
		mutateAsync: mocks.markPaid,
		isPending: false,
	}),
	useStartTrackingBulkMutation: () => ({
		mutateAsync: mocks.startTracking,
		isPending: false,
	}),
}));

vi.mock("#lib/reports/download-blob", () => ({
	downloadBlob: mocks.downloadBlob,
}));

// The factory runs when the module is first imported: the page may import it
// only inside the Export PDF click (T-66.5-77).
vi.mock("#lib/reports/generate-pdf", () => {
	mocks.pdfModuleLoaded();
	return { generatePdfBlob: mocks.generatePdfBlob };
});

vi.mock("sonner", () => ({
	toast: { error: mocks.toastError, success: vi.fn() },
}));

// The real Dialog primitive around a stand-in body: the page owns the
// trigger, which lease opens, the unmount on close and the returnFocusTo it
// gives; the dialog's own behaviour is plan 21's. The stand-in records that
// returnFocusTo and hands it to DialogContent, as the real dialog does. The
// marker outside the Dialog shows it is mounted. The stand-in's note field
// takes focus as it mounts, as the real dialog's does once the lease and its
// ledger are cached (66.5-24): that is what kept Radix from reporting the
// opener, and focus fell to <body> on close.
vi.mock("#components/notices/late-notice-dialog", async () => {
	const { Dialog, DialogContent, DialogDescription, DialogTitle } =
		await vi.importActual<typeof import("#components/ui/dialog")>(
			"#components/ui/dialog",
		);
	return {
		LateNoticeDialog: ({
			open,
			onOpenChange,
			leaseId,
			returnFocusTo,
		}: {
			open: boolean;
			onOpenChange: (open: boolean) => void;
			leaseId: string;
			returnFocusTo?: RefObject<HTMLElement | null>;
		}) => {
			mocks.returnFocusTo = returnFocusTo ?? null;
			return (
				<>
					<span data-testid="late-notice-mounted" />
					<Dialog open={open} onOpenChange={onOpenChange}>
						<DialogContent {...(returnFocusTo ? { returnFocusTo } : {})}>
							<DialogTitle>Late notice</DialogTitle>
							<DialogDescription>{`Late notice for lease ${leaseId}`}</DialogDescription>
							<textarea aria-label="Note to your tenant (optional)" autoFocus />
						</DialogContent>
					</Dialog>
				</>
			);
		},
	};
});

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: ({ count }: { count: number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: (): VirtualItem[] =>
			Array.from({ length: count }, (_, index) => ({
				index,
				start: index * 64,
				size: 64,
				end: index * 64 + 64,
				key: index,
				lane: 0,
			})),
		measureElement: () => undefined,
	}),
}));

/** The fixture roll, for `month` (`YYYY-MM`). */
function rollFor(month: string, overrides: Partial<RentRoll> = {}): RentRoll {
	return rentRollFixture({ month: `${month}-01`, today: TODAY, ...overrides });
}

/** A roll with no units at all (and so no property group). */
function noUnitsRoll(): RentRoll {
	return rollFor("2026-12", {
		earliestMonth: null,
		totals: {
			lateLeases: 0,
			trackedLeases: 0,
			untrackedLeases: 0,
			vacantUnits: 0,
			units: 0,
			properties: 0,
			charged: null,
			received: null,
			monthBalance: null,
			earlierBalance: null,
			totalOwed: null,
		},
		properties: [],
	});
}

function deferred<T>() {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function renderPage(params: Record<string, string> = {}) {
	for (const [key, value] of Object.entries(params)) mocks.url.set(key, value);
	// The app's global keepPreviousData (query-provider.tsx): a month change
	// keeps the previous month on screen while the new one loads.
	const client = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0, placeholderData: keepPreviousData },
		},
	});
	return {
		client,
		...render(
			<QueryClientProvider client={client}>
				<RentRollPage />
			</QueryClientProvider>,
		),
	};
}

/** The strip tile labelled `label` (the table's column headers share some labels). */
function tile(label: string): HTMLElement {
	const card = screen
		.getAllByText(label)
		.find((element) => element.closest("th") === null)
		?.closest<HTMLElement>("[data-slot='card']");
	if (!card) throw new Error(`no strip tile labelled ${label}`);
	return card;
}

function exportButton(name: "Export CSV" | "Export PDF") {
	return screen.getByRole("button", { name });
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.url.clear();
	mocks.writes.length = 0;
	mocks.returnFocusTo = null;
	mocks.fetchRoll.mockImplementation(async (month) => rollFor(month));
	mocks.fetchUpcoming.mockResolvedValue([]);
	mocks.generatePdfBlob.mockReturnValue(new Blob(["%PDF"]));
	mocks.markPaid.mockResolvedValue({ done: 1, failed: 0 });
	mocks.startTracking.mockResolvedValue({ done: 1, failed: 0 });
});

describe("/rent-roll with no ?month=", () => {
	it("queries the owner's current month and shows the header, strip and note", async () => {
		renderPage();

		expect(
			await screen.findByRole("heading", { level: 1, name: "Rent Roll" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"What each unit's tenant owes for the month, from your rent ledger.",
			),
		).toBeInTheDocument();
		expect(mocks.fetchRoll).toHaveBeenCalledWith("2026-12", TODAY);
		expect(mocks.fetchRoll).toHaveBeenCalledTimes(1);

		// The four tiles, each with the figure SQL sent (8888.88 is not the
		// row sum: nothing is recomputed in TS).
		await screen.findByText("Charged in December 2026");
		expect(tile("Charged in December 2026")).toHaveTextContent("$1,500.00");
		expect(tile("Received")).toHaveTextContent("$0.00");
		expect(tile("Total owed")).toHaveTextContent("$8,888.88");
		expect(within(tile("Late")).getByText("1 lease")).toHaveClass(
			"text-destructive-text",
		);

		expect(
			screen.getByText(
				"Balances as of Dec 14, 2026. Totals cover tracked leases only. 2 leases not tracked are left out.",
			),
		).toBeInTheDocument();

		// The table card: its month, the count line and the rows.
		expect(
			screen.getByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent(
			"December 2026: 4 units across 2 properties",
		);
		expect(
			screen.getByRole("link", { name: "Unit 1, Ana Diaz, open ledger" }),
		).toBeInTheDocument();
		// The fixture's one late row, and only it, offers the notice.
		expect(
			screen
				.getAllByRole("button", { name: /Send late notice/ })
				.map((button) => button.getAttribute("aria-label")),
		).toEqual(["Send late notice to Ana Diaz, Unit 1"]);
		expect(mocks.writes).toEqual([]);
	});

	it("says one untracked lease 'is' left out", async () => {
		mocks.fetchRoll.mockResolvedValue(
			rollFor("2026-12", {
				totals: { ...rentRollFixture().totals, untrackedLeases: 1 },
			}),
		);
		renderPage();

		expect(
			await screen.findByText(
				"Balances as of Dec 14, 2026. Totals cover tracked leases only. 1 lease not tracked is left out.",
			),
		).toBeInTheDocument();
	});

	it("keeps the Late figure uncoloured with no late lease", async () => {
		mocks.fetchRoll.mockResolvedValue(
			rollFor("2026-12", {
				totals: { ...rentRollFixture().totals, lateLeases: 0 },
			}),
		);
		renderPage();

		await screen.findByText("Charged in December 2026");
		expect(within(tile("Late")).getByText("0 leases")).not.toHaveClass(
			"text-destructive-text",
		);
	});
	it("never prints a missing strip figure as $0.00 (ROLL-04)", async () => {
		// The mapper rejects this roll (a tracked total with no figure); the
		// strip still reads text rather than a zero if one ever got through.
		mocks.fetchRoll.mockResolvedValue(
			rollFor("2026-12", {
				totals: { ...rentRollFixture().totals, received: null },
			}),
		);
		renderPage();

		await screen.findByText("Charged in December 2026");
		expect(tile("Received")).toHaveTextContent("Not tracked");
		expect(tile("Received")).not.toHaveTextContent("$");
	});
});

describe("?month= (D-06, UI-02, UI-03)", () => {
	it("queries a month within the floor; Previous pushes it, the current month clears it", async () => {
		const user = userEvent.setup();
		renderPage({ month: "2026-11" });

		expect(
			await screen.findByRole("heading", { level: 2, name: "November 2026" }),
		).toBeInTheDocument();
		expect(mocks.fetchRoll).toHaveBeenCalledWith("2026-11", TODAY);
		expect(mocks.fetchRoll).not.toHaveBeenCalledWith("2026-12", TODAY);
		expect(mocks.writes).toEqual([]);

		await user.click(screen.getByRole("button", { name: "Previous month" }));
		expect(mocks.url.get("month")).toBe("2026-10");
		expect(mocks.writes.at(-1)).toEqual({
			key: "month",
			value: "2026-10",
			history: "push",
		});
		expect(
			await screen.findByRole("heading", { level: 2, name: "October 2026" }),
		).toBeInTheDocument();
		// October is the floor (earliest_month 2026-10-01).
		expectUnavailable(screen.getByRole("button", { name: "Previous month" }));

		await user.click(screen.getByRole("button", { name: "Next month" }));
		await user.click(screen.getByRole("button", { name: "Next month" }));
		expect(mocks.url.has("month")).toBe(false);
		expect(mocks.writes.at(-1)).toEqual({
			key: "month",
			value: null,
			history: "push",
		});
		expect(
			await screen.findByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
		expectUnavailable(screen.getByRole("button", { name: "Next month" }));
	});

	it.each([
		["a future month", "2027-01"],
		["a malformed value", "banana"],
		["month 13", "2026-13"],
		["year 0, which Postgres refuses", "0000-06"],
		["a year before 1900", "1899-12"],
		["a whole day", "2026-11-05"],
		["the current month itself", "2026-12"],
	])("drops %s with replace and shows the current month", async (_, value) => {
		renderPage({ month: value });

		expect(
			await screen.findByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
		await waitFor(() => expect(mocks.url.has("month")).toBe(false));
		expect(mocks.writes).toEqual([
			{ key: "month", value: null, history: "replace" },
		]);
		for (const [month] of mocks.fetchRoll.mock.calls) {
			expect(month).toBe("2026-12");
		}
	});

	it("shows the skeleton for a month before the floor, never its rows, then drops it", async () => {
		const august = deferred<RentRoll>();
		const december = deferred<RentRoll>();
		mocks.fetchRoll.mockImplementation((month) =>
			month === "2026-08" ? august.promise : december.promise,
		);
		const { container } = renderPage({ month: "2026-08" });

		// Before the first response: the page skeleton, no header controls.
		expect(container.querySelector("[data-slot='skeleton']")).not.toBe(null);
		expect(screen.queryByRole("heading", { level: 1 })).toBe(null);
		expect(mocks.fetchRoll).toHaveBeenCalledWith("2026-08", TODAY);

		// August answers with its rows, but it is before earliest_month.
		august.resolve(
			rollFor("2026-08", {
				properties: [
					{
						...rentRollFixture().properties[0]!,
						rows: [trackedRow({ tenantName: "August Tenant" })],
					},
				],
			}),
		);
		await waitFor(() => expect(mocks.url.has("month")).toBe(false));
		expect(mocks.writes).toEqual([
			{ key: "month", value: null, history: "replace" },
		]);
		await waitFor(() =>
			expect(mocks.fetchRoll).toHaveBeenCalledWith("2026-12", TODAY),
		);
		// While December loads, August is the placeholder: it never shows.
		expect(screen.queryByText(/August Tenant/)).toBe(null);
		expect(screen.queryByText("August 2026")).toBe(null);
		expect(container.querySelector("[data-slot='skeleton']")).not.toBe(null);

		december.resolve(rollFor("2026-12"));
		expect(
			await screen.findByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
		expect(screen.queryByText(/August Tenant/)).toBe(null);
	});

	it("drops any past month when no lease was ever tracked (floor null)", async () => {
		mocks.fetchRoll.mockImplementation(async (month) =>
			rollFor(month, { earliestMonth: null }),
		);
		renderPage({ month: "2026-11" });

		await waitFor(() => expect(mocks.url.has("month")).toBe(false));
		expect(mocks.writes).toEqual([
			{ key: "month", value: null, history: "replace" },
		]);
		expect(
			await screen.findByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
	});

	it("keeps the previous month on screen while the next loads, busy and unexportable", async () => {
		const user = userEvent.setup();
		const october = deferred<RentRoll>();
		mocks.fetchRoll.mockImplementation(async (month) =>
			month === "2026-10" ? october.promise : rollFor(month),
		);
		renderPage({ month: "2026-11" });
		await screen.findByRole("heading", { level: 2, name: "November 2026" });

		await user.click(screen.getByRole("button", { name: "Previous month" }));

		// November's rows, count and month stay until October answers.
		expect(
			screen.getByRole("heading", { level: 2, name: "November 2026" }),
		).toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent(/^November 2026: /);
		expect(
			screen.getByRole("link", { name: "Unit 1, Ana Diaz, open ledger" }),
		).toBeInTheDocument();
		expect(
			screen
				.getByRole("heading", { level: 2, name: "November 2026" })
				.closest("[data-slot='card']"),
		).toHaveAttribute("aria-busy", "true");
		for (const name of ["Export CSV", "Export PDF"] as const) {
			expect(exportButton(name)).toHaveAttribute("aria-disabled", "true");
			expect(exportButton(name)).toHaveAccessibleDescription(
				"The rent roll is still loading.",
			);
		}
		await user.click(exportButton("Export CSV"));
		expect(mocks.downloadBlob).not.toHaveBeenCalled();

		october.resolve(rollFor("2026-10"));
		expect(
			await screen.findByRole("heading", { level: 2, name: "October 2026" }),
		).toBeInTheDocument();
		// The live region's text changes with the month, so it is announced
		// even though the unit and property counts are the same.
		expect(screen.getByRole("status")).toHaveTextContent(/^October 2026: /);
		expect(exportButton("Export CSV")).not.toHaveAttribute("aria-disabled");
	});
});

const PAID_LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000005";
const DUE_LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000006";

/** One row of each status: late, paid, not late, vacant and not tracked. */
function everyStatusRoll(): RentRoll {
	return rollFor("2026-12", {
		properties: [
			{
				...MAPLE_COURT,
				unitCount: 5,
				rows: [
					trackedRow(),
					trackedRow({
						unitId: "2b3c4d5e-0000-4000-8000-000000000005",
						unitNumber: "4",
						leaseId: PAID_LEASE_ID,
						tenantName: "Cara Paid",
						received: 1500,
						monthBalance: 0,
						earlierBalance: 0,
						totalOwed: 0,
						daysLate: null,
					}),
					trackedRow({
						unitId: "2b3c4d5e-0000-4000-8000-000000000006",
						unitNumber: "5",
						leaseId: DUE_LEASE_ID,
						tenantName: "Dev Due",
						earlierBalance: 0,
						totalOwed: 1500,
						daysLate: null,
					}),
					vacantRow(),
					untrackedRow(),
				],
			},
			OAK_ROW,
		],
	});
}

describe("Send late notice (UI-10, D-17, ROLL-03)", () => {
	it("is offered on the late row only", async () => {
		mocks.fetchRoll.mockResolvedValue(everyStatusRoll());
		renderPage();

		const sends = await screen.findAllByRole("button", {
			name: /Send late notice/,
		});
		expect(sends.map((button) => button.getAttribute("aria-label"))).toEqual([
			"Send late notice to Ana Diaz, Unit 1",
		]);
		// The other rows are on screen, each with its own status, and offer none.
		for (const { unit, status } of [
			{ unit: "Unit 4", status: "Paid" },
			{ unit: "Unit 5", status: "Not late" },
			{ unit: "Unit 2", status: "Vacant" },
			{ unit: "Unit 3", status: "Not tracked" },
			{ unit: "Main House", status: "Not tracked" },
		]) {
			const row = screen
				.getAllByRole("row")
				.find((element) => element.textContent?.includes(unit));
			if (!row) throw new Error(`no row for ${unit}`);
			expect(within(row).getAllByText(status).length).toBeGreaterThan(0);
			expect(within(row).queryByRole("button")).toBeNull();
		}
		expect(screen.queryByTestId("late-notice-mounted")).toBeNull();
	});

	it("opens the late notice for that row's lease, and unmounts it on close with focus back on the row", async () => {
		const user = userEvent.setup();
		mocks.fetchRoll.mockResolvedValue(everyStatusRoll());
		renderPage();

		const send = await screen.findByRole("button", {
			name: "Send late notice to Ana Diaz, Unit 1",
		});
		await user.click(send);

		const dialog = await screen.findByRole("dialog", { name: "Late notice" });
		expect(dialog).toHaveAccessibleDescription(
			`Late notice for lease ${LATE_LEASE_ID}`,
		);
		expect(
			within(dialog).getByLabelText("Note to your tenant (optional)"),
		).toHaveFocus();

		await user.keyboard("{Escape}");
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
		expect(screen.queryByTestId("late-notice-mounted")).toBeNull();
		await waitFor(() => {
			expect(send).toHaveFocus();
		});
	});

	// 66.5 review cycle 6: when a refetch took the late row's button away (its
	// lease deleted; the dialog's lease_not_found refreshes the roll for
	// this), focus fell to <body> on close.
	it("gives the dialog the table card's heading to return focus to, which outlives the row a refetch takes away", async () => {
		const user = userEvent.setup();
		mocks.fetchRoll.mockResolvedValue(everyStatusRoll());
		const { client } = renderPage();

		const heading = await screen.findByRole("heading", {
			level: 2,
			name: "December 2026",
		});
		await user.click(
			await screen.findByRole("button", {
				name: "Send late notice to Ana Diaz, Unit 1",
			}),
		);
		await screen.findByRole("dialog", { name: "Late notice" });
		expect(mocks.returnFocusTo?.current).toBe(heading);

		// The lease is deleted while the dialog is open: the roll no longer
		// lists it, and unit 1 reads Vacant.
		const [maple, ...others] = everyStatusRoll().properties;
		if (!maple) throw new Error("no Maple Court in the fixture");
		mocks.fetchRoll.mockResolvedValue(
			rollFor("2026-12", {
				properties: [
					{
						...maple,
						rows: [
							vacantRow({ unitId: trackedRow().unitId, unitNumber: "1" }),
							...maple.rows.slice(1),
						],
					},
					...others,
				],
			}),
		);
		await act(() => client.invalidateQueries({ queryKey: rentRollKeys.all }));
		await waitFor(() =>
			expect(
				screen.queryByRole("button", {
					name: "Send late notice to Ana Diaz, Unit 1",
					hidden: true,
				}),
			).toBeNull(),
		);

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(heading).toHaveFocus());
	});
});

describe("the States Matrix", () => {
	it("replaces the strip with the callout, and shows no money figure, when no lease is tracked (UI-11)", async () => {
		mocks.fetchRoll.mockResolvedValue(untrackedOnlyRoll());
		renderPage();

		expect(
			await screen.findByText("No lease is tracked for December 2026"),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"The rent roll reads your rent ledger. Start tracking all your leases below, or a single lease from its Ledger tab, to see what's charged, received and owed.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText(/Charged in/)).toBe(null);
		expect(screen.queryByText(/Balances as of/)).toBe(null);
		// The table still lists the untracked lease, as text, never $0.00.
		expect(
			screen.getByRole("link", { name: "Main House, Ben Ode, open ledger" }),
		).toBeInTheDocument();
		// The only dollar figure is the lease's own rent, a reference shown for
		// tracked and untracked leases alike (D-04, S2): no total, no ledger
		// figure, no $0.00.
		const text = document.body.textContent ?? "";
		expect(text.match(/\$[\d,.]+/g)).toEqual(["$950.00"]);
	});

	it("says when tracking starts, not that it hasn't been set up", async () => {
		mocks.fetchRoll.mockResolvedValue(untrackedOnlyRoll());
		mocks.fetchUpcoming.mockResolvedValue([
			{ leaseId: OAK_LEASE_ID, startsOn: "2027-01-01" },
		]);
		renderPage();

		expect(
			await screen.findByText("Rent tracking starts Jan 1, 2027"),
		).toBeInTheDocument();
		expect(screen.getByText(/choose Start earlier/)).toBeInTheDocument();
		expect(screen.queryByText(/No lease is tracked/)).toBeNull();
		for (const link of screen.getAllByRole("link", {
			name: "Starts Jan 1, rent tracking, Main House, Ben Ode",
		}))
			expect(link).toHaveTextContent("Starts Jan 1");
		expect(screen.queryByText("Start tracking")).toBeNull();
	});

	it("offers Add property, and no export, with no units", async () => {
		mocks.fetchRoll.mockResolvedValue(noUnitsRoll());
		renderPage();

		expect(await screen.findByText("No units yet")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Add a property and its units to see what each tenant owes, month by month.",
			),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add property" })).toHaveAttribute(
			"href",
			"/properties/new",
		);
		expect(screen.queryByText(/Charged in/)).toBe(null);
		expect(screen.queryByText(/No lease is tracked/)).toBe(null);
		for (const name of ["Export CSV", "Export PDF"] as const) {
			expect(exportButton(name)).toHaveAttribute("aria-disabled", "true");
			expect(exportButton(name)).toHaveAccessibleDescription(
				"There's nothing to export for this month.",
			);
		}
		// The picker holds the current month only.
		expectUnavailable(screen.getByRole("button", { name: "Previous month" }));
		expectUnavailable(screen.getByRole("button", { name: "Next month" }));
	});

	// 66.5 review cycle 5: the retry has nothing to show, and the page
	// skeleton replaced the whole page, Try again and the focus on it
	// included.
	it("offers Try again on a load error, keeping the page and moving focus to the table heading while it retries", async () => {
		const user = userEvent.setup();
		const retry = deferred<RentRoll>();
		mocks.fetchRoll
			.mockRejectedValueOnce(new Error("boom"))
			.mockImplementationOnce(() => retry.promise);
		const { container } = renderPage();

		expect(
			await screen.findByText("Couldn't load the rent roll."),
		).toBeInTheDocument();
		expect(screen.queryByText("boom")).toBe(null);
		expect(screen.queryByText(/Charged in/)).toBe(null);
		expect(
			screen.getByRole("heading", { level: 1, name: "Rent Roll" }),
		).toBeInTheDocument();
		expect(exportButton("Export CSV")).toHaveAccessibleDescription(
			"The rent roll couldn't be loaded.",
		);

		await user.click(screen.getByRole("button", { name: "Try again" }));
		expect(mocks.fetchRoll).toHaveBeenCalledTimes(2);
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Try again" })).toBe(null),
		);
		// The header stays, the skeleton rows sit in the table card only, and
		// focus is on the card's heading, not <body>.
		expect(
			screen.getByRole("heading", { level: 1, name: "Rent Roll" }),
		).toBeInTheDocument();
		const heading = screen.getByRole("heading", {
			level: 2,
			name: "December 2026",
		});
		expect(heading).toHaveFocus();
		const skeletons = container.querySelectorAll<HTMLElement>(
			"[data-slot='skeleton']",
		);
		expect(skeletons).toHaveLength(6);
		const card = heading.closest("[data-slot='card']");
		for (const skeleton of skeletons) expect(card).toContainElement(skeleton);

		retry.resolve(rollFor("2026-12"));
		expect(
			await screen.findByText("Charged in December 2026"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { level: 2, name: "December 2026" }),
		).toHaveFocus();
	});

	// The page skeleton would have dropped the arrow just pressed.
	it("keeps the header and the picker when a month is picked after a failed first load", async () => {
		const user = userEvent.setup();
		const december = deferred<RentRoll>();
		mocks.fetchRoll.mockImplementation((month) =>
			month === "2026-11"
				? Promise.reject(new Error("boom"))
				: december.promise,
		);
		renderPage({ month: "2026-11" });
		expect(
			await screen.findByText("Couldn't load the rent roll."),
		).toBeInTheDocument();

		const next = screen.getByRole("button", { name: "Next month" });
		await user.click(next);
		await waitFor(() =>
			expect(mocks.fetchRoll).toHaveBeenCalledWith("2026-12", TODAY),
		);
		expect(
			await screen.findByRole("heading", { level: 2, name: "December 2026" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { level: 1, name: "Rent Roll" }),
		).toBeInTheDocument();
		expect(next).toBeInTheDocument();
		expect(next).toHaveFocus();

		december.resolve(rollFor("2026-12"));
		expect(
			await screen.findByText("Charged in December 2026"),
		).toBeInTheDocument();
	});

	// 66.5 review cycle 5: the live region emptied and the error was in no
	// live region, so a picked month that failed was never announced (WCAG
	// 4.1.3); and Try again left the DOM as the previous month's rows stood
	// in for the retry (keepPreviousData).
	it("announces a picked month that fails, and keeps focus on the table heading through its retry", async () => {
		const user = userEvent.setup();
		const retry = deferred<RentRoll>();
		let octoberCalls = 0;
		mocks.fetchRoll.mockImplementation((month) => {
			if (month !== "2026-10") return Promise.resolve(rollFor(month));
			octoberCalls += 1;
			return octoberCalls === 1
				? Promise.reject(new Error("boom"))
				: retry.promise;
		});
		renderPage({ month: "2026-11" });
		await screen.findByRole("heading", { level: 2, name: "November 2026" });

		await user.click(screen.getByRole("button", { name: "Previous month" }));

		expect(
			await screen.findByText("Couldn't load the rent roll."),
		).toBeInTheDocument();
		const failure = "October 2026: couldn't load the rent roll.";
		expect(screen.getByRole("status")).toHaveTextContent(failure);
		// Out of sight: the card already shows the error.
		expect(within(screen.getByRole("status")).getByText(failure)).toHaveClass(
			"sr-only",
		);

		await user.click(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Try again" })).toBe(null),
		);
		// November stands in while October retries; the heading kept focus.
		expect(
			screen.getByRole("link", { name: "Unit 1, Ana Diaz, open ledger" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { level: 2, name: "November 2026" }),
		).toHaveFocus();

		retry.resolve(rollFor("2026-10"));
		expect(
			await screen.findByRole("heading", { level: 2, name: "October 2026" }),
		).toHaveFocus();
		expect(screen.getByRole("status")).toHaveTextContent(/^October 2026: /);
	});
});

describe("exports (D-08, D-09, UI-12)", () => {
	it("downloads the month shown as rent-roll-YYYY-MM.csv", async () => {
		const user = userEvent.setup();
		renderPage({ month: "2026-11" });
		await screen.findByRole("heading", { level: 2, name: "November 2026" });

		await user.click(exportButton("Export CSV"));

		expect(mocks.downloadBlob).toHaveBeenCalledOnce();
		const [blob, filename] = mocks.downloadBlob.mock.calls[0] as [Blob, string];
		expect(filename).toBe("rent-roll-2026-11.csv");
		expect(blob.type).toBe("text/csv;charset=utf-8");
		expect(await blob.text()).toBe(buildRentRollCsv(rollFor("2026-11")));
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it("loads jsPDF only on the Export PDF click and downloads rent-roll-YYYY-MM.pdf", async () => {
		const user = userEvent.setup();
		renderPage();
		await screen.findByText("Charged in December 2026");
		expect(mocks.pdfModuleLoaded).not.toHaveBeenCalled();

		await user.click(exportButton("Export PDF"));

		await waitFor(() => expect(mocks.downloadBlob).toHaveBeenCalledOnce());
		expect(mocks.pdfModuleLoaded).toHaveBeenCalledOnce();
		expect(mocks.generatePdfBlob).toHaveBeenCalledWith({
			...buildRentRollReport(rollFor("2026-12"), TODAY),
			generatedAt: expect.any(String),
		});
		const [, filename] = mocks.downloadBlob.mock.calls[0] as [Blob, string];
		expect(filename).toBe("rent-roll-2026-12.pdf");
	});

	it("exports the CSV while the PDF's jsPDF import is still in flight", async () => {
		renderPage();
		await screen.findByText("Charged in December 2026");
		// Same tick: the PDF export has started and awaits its import.
		fireEvent.click(exportButton("Export PDF"));
		fireEvent.click(exportButton("Export CSV"));
		const filenames = () =>
			mocks.downloadBlob.mock.calls.map((call) => (call as [Blob, string])[1]);
		expect(filenames()).toEqual(["rent-roll-2026-12.csv"]);
		await waitFor(() =>
			expect(filenames()).toEqual([
				"rent-roll-2026-12.csv",
				"rent-roll-2026-12.pdf",
			]),
		);
	});

	it("toasts a sanitized message when the PDF fails", async () => {
		const user = userEvent.setup();
		mocks.generatePdfBlob.mockImplementation(() => {
			throw new TypeError("Cannot read properties of undefined");
		});
		renderPage();
		await screen.findByText("Charged in December 2026");

		await user.click(exportButton("Export PDF"));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				"Couldn't export the rent roll",
				{ description: "Please try again." },
			),
		);
		expect(mocks.downloadBlob).not.toHaveBeenCalled();
		// The button is usable again.
		expect(exportButton("Export PDF")).toHaveTextContent("Export PDF");
	});
});

describe("bulk actions (fix list P3 UX-2, UX-3)", () => {
	const SECOND_ID = "3c4d5e6f-0000-4000-8000-000000000021";
	const SELECT_ALL = "Select all leases with an unpaid balance";
	/** The fixture with a second lease owing $750.50 this month. */
	const twoOwing = (month: string) =>
		rollFor(month, {
			properties: [
				{
					...MAPLE_COURT,
					rows: [
						...MAPLE_COURT.rows,
						trackedRow({
							leaseId: SECOND_ID,
							unitNumber: "4",
							tenantName: "Cy Vance",
							charged: 750.5,
							monthBalance: 750.5,
							earlierBalance: 0,
							totalOwed: 750.5,
							daysLate: null,
						}),
					],
				},
				OAK_ROW,
			],
		});
	const box = (name: string) => screen.getByRole("checkbox", { name });
	const heading = () =>
		screen.getByRole("heading", { level: 2, name: "December 2026" });

	it("marks the checked leases paid for their month balance, asking once for the date and method", async () => {
		mocks.fetchRoll.mockImplementation(async (month) => twoOwing(month));
		const user = userEvent.setup();
		renderPage();

		const off = await screen.findByRole("button", { name: "Mark paid (0)" });
		expect(off).toBeDisabled();
		await user.click(box("Select Unit 1, Ana Diaz"));
		expect(screen.getByText("1 lease selected, $1,500.00")).toBeInTheDocument();
		expect(box(SELECT_ALL)).not.toBeChecked();
		await user.click(box(SELECT_ALL));
		expect(
			screen.getByText("2 leases selected, $2,250.50"),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Mark paid (2)" }));
		const dialog = await screen.findByRole("dialog", {
			name: "Mark 2 leases paid",
		});
		expect(dialog).toHaveTextContent(
			"Records what each lease still owes for December 2026, $2,250.50 in total, as money you have already received. Earlier balances aren't included.",
		);
		await user.click(within(dialog).getByRole("button", { name: "Mark paid" }));
		// The method is asked for on submit, not before.
		expect(
			await within(dialog).findByText(
				"Add a label for how this was received (cash, check, Zelle).",
			),
		).toBeInTheDocument();
		expect(mocks.markPaid).not.toHaveBeenCalled();

		await user.click(within(dialog).getByRole("button", { name: "Zelle" }));
		await user.click(within(dialog).getByRole("button", { name: "Mark paid" }));

		await waitFor(() => expect(mocks.markPaid).toHaveBeenCalledTimes(1));
		expect(mocks.markPaid).toHaveBeenCalledWith({
			month: "2026-12",
			leases: [
				{ leaseId: LATE_LEASE_ID, balance: 1500 },
				{ leaseId: SECOND_ID, balance: 750.5 },
			],
			receivedDate: formatLocalYmd(new Date()),
			method: "Zelle",
		});
		// The refetch can take the bar, so focus goes to the card's heading.
		await waitFor(() => expect(heading()).toHaveFocus());
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	// Fix list P3 UX-12: the date takes typing, so a future one can be entered.
	it("focuses the date, and refuses a future date or a wrong year", async () => {
		const user = userEvent.setup();
		renderPage();
		await screen.findByRole("button", { name: "Mark paid (0)" });
		await user.click(box(SELECT_ALL));
		await user.click(screen.getByRole("button", { name: "Mark paid (1)" }));
		const dialog = await screen.findByRole("dialog");
		const date = within(dialog).getByLabelText("Date received");
		expect(date).toHaveFocus();
		await user.click(within(dialog).getByRole("button", { name: "Zelle" }));

		fireEvent.change(date, { target: { value: "2099-01-01" } });
		expect(
			within(dialog).getByText("Choose today or an earlier date."),
		).toBeInTheDocument();
		await user.click(within(dialog).getByRole("button", { name: "Mark paid" }));

		fireEvent.change(date, { target: { value: "1026-12-01" } });
		expect(
			within(dialog).getByText("Enter a year from 1900 to 2100."),
		).toBeInTheDocument();
		await user.click(within(dialog).getByRole("button", { name: "Mark paid" }));
		expect(mocks.markPaid).not.toHaveBeenCalled();
	});

	it("select-all checks every payable lease, then none", async () => {
		mocks.fetchRoll.mockImplementation(async (month) => twoOwing(month));
		const user = userEvent.setup();
		renderPage();
		await screen.findByRole("button", { name: "Mark paid (0)" });

		await user.click(box(SELECT_ALL));
		expectAvailable(screen.getByRole("button", { name: "Mark paid (2)" }));
		await user.click(box(SELECT_ALL));
		expect(
			screen.getByRole("button", { name: "Mark paid (0)" }),
		).toBeDisabled();
	});

	it("never carries a selection to another month", async () => {
		const user = userEvent.setup();
		renderPage();
		await screen.findByRole("button", { name: "Mark paid (0)" });
		await user.click(box(SELECT_ALL));

		await user.click(screen.getByRole("button", { name: /previous month/i }));
		await screen.findByRole("heading", { level: 2, name: "November 2026" });
		expect(
			await screen.findByRole("button", { name: "Mark paid (0)" }),
		).toBeDisabled();
	});

	it("returns focus to its button when the owner cancels", async () => {
		const user = userEvent.setup();
		renderPage();
		await screen.findByRole("button", { name: "Mark paid (0)" });
		await user.click(box(SELECT_ALL));
		await user.click(screen.getByRole("button", { name: "Mark paid (1)" }));
		await user.click(await screen.findByRole("button", { name: "Cancel" }));

		await waitFor(() =>
			expect(
				screen.getByRole("button", { name: "Mark paid (1)" }),
			).toHaveFocus(),
		);
		expect(mocks.markPaid).not.toHaveBeenCalled();
	});

	it("starts every untracked lease from one date, the first of the month", async () => {
		const user = userEvent.setup();
		renderPage();
		await user.click(
			await screen.findByRole("button", {
				name: "Start tracking all untracked leases",
			}),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "Start tracking all untracked leases",
		});
		expect(dialog).toHaveTextContent(
			"Starts a rent ledger for 2 leases from one date, with an opening balance of $0.",
		);
		expect(dialog).toHaveTextContent(
			"Start that lease from its own Ledger tab first, then start the rest here.",
		);
		expect(within(dialog).getByLabelText("Start tracking from")).toHaveValue(
			"2026-12-01",
		);
		expect(within(dialog).getByLabelText("Start tracking from")).toHaveFocus();

		await user.click(
			within(dialog).getByRole("button", { name: "Start tracking 2 leases" }),
		);
		await waitFor(() => expect(mocks.startTracking).toHaveBeenCalledTimes(1));
		expect(mocks.startTracking).toHaveBeenCalledWith({
			leaseIds: [UNTRACKED_LEASE_ID, OAK_LEASE_ID],
			startDate: "2026-12-01",
		});
		await waitFor(() => expect(heading()).toHaveFocus());
	});

	// The roll reads a lease whose ledger starts next month as untracked, and
	// start_lease_ledger refuses to start it again.
	it("leaves out a lease whose ledger already starts later", async () => {
		mocks.fetchUpcoming.mockResolvedValue([
			{ leaseId: UNTRACKED_LEASE_ID, startsOn: "2027-01-01" },
		]);
		const user = userEvent.setup();
		renderPage();
		await user.click(
			await screen.findByRole("button", {
				name: "Start tracking all untracked leases",
			}),
		);
		await user.click(
			await screen.findByRole("button", { name: "Start tracking 1 lease" }),
		);
		await waitFor(() =>
			expect(mocks.startTracking).toHaveBeenCalledWith({
				leaseIds: [OAK_LEASE_ID],
				startDate: "2026-12-01",
			}),
		);
		expect(mocks.fetchUpcoming).toHaveBeenCalledWith(TODAY);
	});

	it.each([
		[
			"every untracked lease's ledger starts later",
			async () =>
				[UNTRACKED_LEASE_ID, OAK_LEASE_ID].map((leaseId) => ({
					leaseId,
					startsOn: "2027-01-01",
				})),
		],
		[
			"which ledgers start later can't be read",
			() => Promise.reject(new Error("boom")),
		],
	])("offers no bulk start when %s", async (_, upcoming) => {
		mocks.fetchUpcoming.mockImplementation(upcoming);
		renderPage();
		const heading = await screen.findByRole("heading", {
			level: 2,
			name: "December 2026",
		});
		await screen.findByRole("button", { name: "Mark paid (0)" });
		await waitFor(() =>
			expect(heading.closest("[data-slot='card']")).toHaveAttribute(
				"aria-busy",
				"false",
			),
		);
		expect(
			screen.queryByRole("button", {
				name: "Start tracking all untracked leases",
			}),
		).not.toBeInTheDocument();
	});

	it("offers the bulk start on the current month only", async () => {
		renderPage({ month: "2026-11" });
		// The bar is there for November's unpaid lease, without the start.
		await screen.findByRole("button", { name: "Mark paid (0)" });
		expect(
			screen.queryByRole("button", {
				name: "Start tracking all untracked leases",
			}),
		).not.toBeInTheDocument();
	});

	it("shows no bar when no lease can be marked paid or started", async () => {
		mocks.fetchRoll.mockImplementation(async (month) =>
			rollFor(month, {
				properties: [
					{
						...MAPLE_COURT,
						rows: [trackedRow({ received: 1500, monthBalance: 0 })],
					},
				],
			}),
		);
		renderPage();
		await screen.findByText("Charged in December 2026");
		expect(
			screen.queryByRole("group", { name: "Bulk actions" }),
		).not.toBeInTheDocument();
		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
	});
});
