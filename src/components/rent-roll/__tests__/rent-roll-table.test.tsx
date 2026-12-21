/**
 * 66.5 UI-SPEC S2 (UI-04..UI-10): the grouped, virtualized rent roll table.
 *
 * Pins the virtualizer's per-kind heights, the table's roles and row count,
 * the column headers, and every row kind: a late lease (figures, badge, ledger
 * link), an untracked lease ("Not tracked" in each ledger cell, never $0.00,
 * and Start tracking), a vacant unit (no link, no figure), the property
 * header and the subtotal (the SQL figure, not the row sum). The Send late
 * notice action renders on late rows only, and only when the page passes a
 * handler. Total owed is never coloured (UI-09).
 *
 * jsdom has no layout, so the focus-ring and underline geometry of 66.5
 * review cycle 5 was measured in Chromium; these tests pin the classes that
 * keep it: the scroll box's bottom scroll padding, the Send late notice
 * button at its column's start, and line 2's Start tracking link truncating
 * itself with no clipping box around it, underlined at rest.
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RentRollTable } from "../rent-roll-table";
import {
	FORMULA_TENANT,
	LATE_LEASE_ID,
	MAPLE_COURT,
	OAK_LEASE_ID,
	OAK_ROW,
	rentRollFixture,
	trackedRow,
	UNTRACKED_LEASE_ID,
} from "./rent-roll-fixture";

const mocks = vi.hoisted(() => ({ virtualizerOptions: vi.fn() }));

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: (options: {
		count: number;
		estimateSize: (index: number) => number;
	}) => {
		mocks.virtualizerOptions(options);
		const sizes = Array.from({ length: options.count }, (_, index) =>
			options.estimateSize(index),
		);
		const starts = sizes.map((_, index) =>
			sizes.slice(0, index).reduce((sum, size) => sum + size, 0),
		);
		return {
			getTotalSize: () => sizes.reduce((sum, size) => sum + size, 0),
			getVirtualItems: (): VirtualItem[] =>
				sizes.map((size, index) => ({
					index,
					start: starts[index] ?? 0,
					size,
					end: (starts[index] ?? 0) + size,
					key: index,
					lane: 0,
				})),
			measureElement: () => undefined,
		};
	},
}));

const LATE_LINK = "Unit 1, Ana Diaz, open ledger";
const UNTRACKED_LINK = 'Unit 3, =HYPERLINK("x"), open ledger';

function rowOf(element: HTMLElement): HTMLElement {
	const row = element.closest("tr");
	if (!row) throw new Error("not inside a table row");
	return row;
}

function rowWithText(text: string): HTMLElement {
	return rowOf(screen.getByText(text));
}

/** The row's cells in column order: Unit .. Actions. */
function cellsOf(row: HTMLElement): HTMLElement[] {
	return within(row).getAllByRole("cell");
}

/** The Unit cell of the row holding `element`. */
function unitCellOf(element: HTMLElement): HTMLElement {
	const cell = cellsOf(rowOf(element))[0];
	if (!cell) throw new Error("a row without cells");
	return cell;
}

/** `element`'s ancestors, from its parent up to and including `root`. */
function ancestorsUpTo(element: HTMLElement, root: HTMLElement): HTMLElement[] {
	const ancestors: HTMLElement[] = [];
	for (let node = element.parentElement; node; node = node.parentElement) {
		ancestors.push(node);
		if (node === root) return ancestors;
	}
	throw new Error("root is not an ancestor of the element");
}

/** Classes that make a box clip what overflows it, focus rings included. */
const CLIPPING_CLASSES = ["truncate", "overflow-hidden", "overflow-clip"];

const TOTAL_OWED = 5;

beforeEach(() => {
	vi.clearAllMocks();
});

describe("RentRollTable (UI-04)", () => {
	it("virtualizes the items at 44 / 64 / 56px with overscan 5", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const options = mocks.virtualizerOptions.mock.calls[0]?.[0];
		expect(options.count).toBe(7);
		expect(options.overscan).toBe(5);
		expect(
			Array.from({ length: 7 }, (_, index) => options.estimateSize(index)),
		).toEqual([44, 64, 64, 64, 56, 44, 64]);
	});

	// The real virtualizer re-measures on a getItemKey change, never on an
	// estimateSize change: without item keys, a same-length roll with another
	// mix of kinds kept the previous roll's row heights.
	it("keys rows by item, so a same-length roll with another mix re-measures", () => {
		const { rerender } = render(<RentRollTable roll={rentRollFixture()} />);
		const first = mocks.virtualizerOptions.mock.calls.at(-1)?.[0];
		const reshaped = rentRollFixture({
			properties: [
				{ ...MAPLE_COURT, subtotal: OAK_ROW.subtotal },
				{
					...OAK_ROW,
					rows: [trackedRow({ leaseId: OAK_LEASE_ID })],
					subtotal: MAPLE_COURT.subtotal,
				},
			],
		});
		rerender(<RentRollTable roll={reshaped} />);
		const second = mocks.virtualizerOptions.mock.calls.at(-1)?.[0];

		expect(second.count).toBe(first.count);
		expect(first.getItemKey(4)).toBe(`subtotal:${MAPLE_COURT.propertyId}`);
		expect(second.getItemKey(4)).toBe(`property:${OAK_ROW.propertyId}`);
		expect(second.getItemKey).not.toBe(first.getItemKey);
		expect(
			Array.from({ length: second.count }, (_, index) =>
				second.estimateSize(index),
			),
		).toEqual([44, 64, 64, 64, 44, 64, 56]);
	});

	// WCAG 2.1.1: a roll of vacant rows only has no focusable row, so the
	// scroll box itself takes the tab stop while it overflows.
	it("makes its scroll box a tab stop while the rows overflow it", () => {
		vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(320);
		try {
			render(<RentRollTable roll={rentRollFixture()} />);
			const box = screen.getByRole("region", {
				name: "Rent roll, December 2026",
			});
			expect(box).toContainElement(screen.getByRole("table"));
			expect(box).toHaveAttribute("tabindex", "0");
			expect(box.className).toContain("overflow-auto");
			// Tab scrolls a row control to below the 45px sticky header.
			expect(box.className).toContain("scroll-pt-12");
			// And to 4px above the bottom edge, clear of its 3px focus ring.
			expect(box.className).toContain("scroll-pb-1");
		} finally {
			vi.restoreAllMocks();
		}
	});

	it("names the table's rows and its 8 columns", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		expect(screen.getByRole("table")).toHaveAttribute("aria-rowcount", "8");
		expect(
			screen.getAllByRole("columnheader").map((header) => header.textContent),
		).toEqual([
			"Unit",
			"Lease rent",
			"Charged",
			"Received",
			"Earlier balance",
			"Total owed",
			"Days late",
			"Actions",
		]);
		expect(screen.getByText("Actions")).toHaveClass("sr-only");
		const rows = screen.getAllByRole("row");
		expect(rows.map((row) => row.getAttribute("aria-rowindex"))).toEqual([
			"1",
			"2",
			"3",
			"4",
			"5",
			"6",
			"7",
			"8",
		]);
	});

	it("heads each property with its name and unit count", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const headers = screen.getAllByRole("rowheader");
		expect(headers.map((header) => header.textContent)).toEqual([
			"Maple Court3 units",
			"Oak Row1 unit",
		]);
		expect(headers[0]).toHaveAttribute("aria-colspan", "8");
	});
});

describe("RentRollTable rows (UI-06..UI-10)", () => {
	it("shows a late lease's figures, its badge and its ledger link", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const link = screen.getByRole("link", { name: LATE_LINK });
		expect(link).toHaveAttribute("href", `/leases/${LATE_LEASE_ID}?tab=ledger`);
		expect(link).toHaveTextContent("Unit 1");
		const cells = cellsOf(rowOf(link));
		expect(cells.slice(1, 6).map((cell) => cell.textContent)).toEqual([
			"$1,500.00",
			"$1,500.00",
			"$0.00",
			"$200.00",
			"$1,700.00",
		]);
		expect(cells[6]).toHaveTextContent("3 days late");
		expect(within(rowOf(link)).getAllByText("3 days late")).toHaveLength(2);
	});

	it("reads Not tracked in each ledger cell of an untracked lease, never $0.00", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const row = rowOf(screen.getByRole("link", { name: UNTRACKED_LINK }));
		const cells = cellsOf(row);
		expect(cells[1]).toHaveTextContent("$1,200.00");
		expect(cells.slice(2, 6).map((cell) => cell.textContent)).toEqual([
			"Not tracked",
			"Not tracked",
			"Not tracked",
			"Not tracked",
		]);
		expect(row.textContent).not.toContain("$0.00");
		const startTracking = within(row).getAllByRole("link", {
			name: 'Start tracking, Unit 3, =HYPERLINK("x")',
		});
		expect(startTracking.length).toBeGreaterThan(0);
		for (const link of startTracking) {
			expect(link).toHaveAttribute(
				"href",
				`/leases/${UNTRACKED_LEASE_ID}?tab=ledger`,
			);
		}
	});

	// 66.5 review cycle 5: inside one truncating line 2, at 320px the link's
	// 3px focus ring kept 1px above and below and none at the sides, and
	// beside the muted name its blue alone set it apart at 1.11:1 (WCAG
	// 1.4.1).
	it("lets line 2's Start tracking link truncate itself, unclipped, underlined at rest", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const unitCell = unitCellOf(
			screen.getByRole("link", { name: UNTRACKED_LINK }),
		);
		const link = within(unitCell).getByRole("link", {
			name: `Start tracking, Unit 3, ${FORMULA_TENANT}`,
		});
		expect(link).toHaveClass(
			"min-w-0",
			"truncate",
			"underline",
			"decoration-current",
			"underline-offset-2",
		);
		const clipping = ancestorsUpTo(link, unitCell).filter((node) =>
			CLIPPING_CLASSES.some((name) => node.classList.contains(name)),
		);
		expect(clipping.map((node) => node.className)).toEqual([]);
		// The separator truncates with the name, so a lead that takes the
		// whole line leaves no "·" hanging after it.
		const line = link.parentElement;
		expect(line).toHaveClass("flex", "min-w-0");
		const name = link.nextElementSibling;
		expect(name).toHaveClass("min-w-0", "flex-1", "truncate");
		expect(name?.firstElementChild).toHaveClass("whitespace-pre");
		expect(name?.textContent).toBe(` · ${FORMULA_TENANT}`);
		// Underlined on line 2 only: the Days late cell's link sits alone in
		// its cell, with no text beside it to tell it apart from.
		const daysLateLink = within(
			cellsOf(rowOf(link))[6] as HTMLElement,
		).getByRole("link");
		expect(daysLateLink).not.toHaveClass("underline");
	});

	it("leads a late row's line 2 with the status as one truncating item", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const unitCell = unitCellOf(screen.getByRole("link", { name: LATE_LINK }));
		const lead = within(unitCell).getByText("3 days late");
		expect(lead).toHaveClass("min-w-0", "truncate", "text-destructive-text");
		expect(lead.parentElement).toHaveClass("flex", "min-w-0");
		expect(lead.parentElement?.textContent).toBe("3 days late · Ana Diaz");
	});

	it("shows a vacant unit with Vacant, no link and no figure", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const row = rowWithText("Unit 2");
		expect(within(row).getByText("Vacant")).toBeInTheDocument();
		expect(within(row).queryByRole("link")).toBeNull();
		expect(within(row).queryByRole("button")).toBeNull();
		expect(row.textContent).not.toContain("$");
	});

	it("totals a property with the subtotal SQL sent, not the row sum", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const row = rowWithText("Maple Court total");
		const cells = cellsOf(row);
		expect(cells[0]).toHaveTextContent(
			"Maple Court total1 lease not tracked, left out",
		);
		expect(cells.slice(1, 6).map((cell) => cell.textContent)).toEqual([
			"",
			"$1,500.00",
			"$0.00",
			"$200.00",
			"$9,999.99",
		]);
		expect(screen.queryByText("Oak Row total")).toBeNull();
	});

	it("offers no Send late notice without a handler", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		expect(
			screen.queryByRole("button", { name: /Send late notice/ }),
		).toBeNull();
	});

	it("offers Send late notice on late rows only, calling the handler", async () => {
		const onSendLateNotice = vi.fn();
		render(
			<RentRollTable
				roll={rentRollFixture()}
				onSendLateNotice={onSendLateNotice}
			/>,
		);
		const buttons = screen.getAllByRole("button", {
			name: /Send late notice/,
		});
		expect(buttons).toHaveLength(1);
		expect(buttons[0]).toHaveAccessibleName(
			"Send late notice to Ana Diaz, Unit 1",
		);
		await userEvent.click(buttons[0] as HTMLElement);
		expect(onSendLateNotice).toHaveBeenCalledWith(
			MAPLE_COURT.rows[0],
			MAPLE_COURT,
		);
	});

	// 66.5 review cycle 5: the Actions column ends at the scroll box's
	// clipping edge. Centred in its 48px column, the 44px button kept 2px on
	// its right, and the edge clipped 1px of its 3px focus ring; at the
	// column's start it keeps 4px.
	it("puts Send late notice at its column's start", () => {
		render(
			<RentRollTable roll={rentRollFixture()} onSendLateNotice={vi.fn()} />,
		);
		const cell = screen
			.getByRole("button", { name: /Send late notice/ })
			.closest("td");
		expect(cell).toHaveClass("w-12", "px-0", "justify-start");
		expect(cell).not.toHaveClass("justify-center");
	});

	it("never colours Total owed (UI-09)", () => {
		render(<RentRollTable roll={rentRollFixture()} />);
		const lateRow = rowOf(screen.getByRole("link", { name: LATE_LINK }));
		const subtotal = rowWithText("Maple Court total");
		for (const cell of [
			cellsOf(lateRow)[TOTAL_OWED],
			cellsOf(subtotal)[TOTAL_OWED],
		]) {
			const classes = [cell, ...(cell?.querySelectorAll("*") ?? [])]
				.map((element) => element?.getAttribute("class") ?? "")
				.join(" ");
			expect(classes).not.toMatch(/destructive|success|warning/);
			expect(classes).toContain("text-foreground");
		}
	});
});

describe("the checkbox column (fix list P3 UX-2)", () => {
	const PAID_ID = "3c4d5e6f-0000-4000-8000-000000000011";
	const EARLIER_ID = "3c4d5e6f-0000-4000-8000-000000000012";
	const roll = rentRollFixture({
		properties: [
			{
				...MAPLE_COURT,
				rows: [
					...MAPLE_COURT.rows,
					trackedRow({
						leaseId: PAID_ID,
						unitNumber: "5",
						tenantName: "Paid Pat",
						received: 1500,
						monthBalance: 0,
						totalOwed: 200,
					}),
					// Nothing charged this month: no charge to record against,
					// whatever the balance reads.
					trackedRow({
						leaseId: EARLIER_ID,
						unitNumber: "6",
						tenantName: "Earlier Eve",
						charged: 0,
						monthBalance: 100,
						hasMonthCharge: false,
					}),
				],
			},
			OAK_ROW,
		],
	});
	const selection = {
		selectedIds: new Set<string>(),
		onToggle: vi.fn(),
		onToggleAll: vi.fn(),
		allSelected: false,
	};

	it("is absent without a selection", () => {
		render(<RentRollTable roll={roll} />);
		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
	});

	it("offers a checkbox only on a row with an unpaid balance this month", async () => {
		const user = userEvent.setup();
		render(<RentRollTable roll={roll} selection={selection} />);

		expect(
			screen
				.getAllByRole("checkbox")
				.map((box) => box.getAttribute("aria-label")),
		).toEqual([
			"Select all leases with an unpaid balance",
			"Select Unit 1, Ana Diaz",
		]);

		await user.click(
			screen.getByRole("checkbox", { name: "Select Unit 1, Ana Diaz" }),
		);
		expect(selection.onToggle).toHaveBeenCalledWith(LATE_LEASE_ID);
		await user.click(
			screen.getByRole("checkbox", {
				name: "Select all leases with an unpaid balance",
			}),
		);
		expect(selection.onToggleAll).toHaveBeenCalledTimes(1);
	});

	it("keeps every row at the header's 9 columns", () => {
		render(<RentRollTable roll={roll} selection={selection} />);
		expect(screen.getAllByRole("columnheader")).toHaveLength(9);
		for (const row of screen.getAllByRole("row")) {
			if (row.closest("thead")) continue;
			const header = within(row).queryByRole("rowheader");
			if (header) expect(header).toHaveAttribute("aria-colspan", "9");
			else expect(cellsOf(row)).toHaveLength(9);
		}
	});

	it("shows which rows are checked", () => {
		render(
			<RentRollTable
				roll={roll}
				selection={{
					...selection,
					selectedIds: new Set([LATE_LEASE_ID]),
					allSelected: true,
				}}
			/>,
		);
		for (const box of screen.getAllByRole("checkbox")) {
			expect(box).toBeChecked();
		}
	});
});
