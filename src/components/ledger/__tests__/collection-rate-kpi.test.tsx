/**
 * Pin the collection-rate KPI contract (LEDGER-08, D-07/D-08, fix list P0-2
 * and P2-11).
 *
 * - The figures are the Rent Roll's: collected ÷ due on tracked leases this
 *   month, from 0 to 100 (the SQL and the mapper hold the range)
 * - No lease tracked: an honest 0% + the "start tracking" helper, no grade
 * - Fewer than 80% of the month's leases tracked: the rate stays, the chip
 *   says "Not enough data" instead of a grade, the description counts the
 *   tracked leases, and the link offers tracking
 * - Nothing due on tracked leases: the empty-value dash, never "0%", and a
 *   description that says so
 * - Otherwise the grade is a WORD in the muted body colour, never an icon (QA
 *   2026-11-29 F43) and never `getCollectionRateStatus`'s placeholder label
 *   strings ("TARGET:", "[OK]", "WARNING:", "[DOWN]") or vivid colour tokens
 * - It takes the row's tile classes (className) in every state
 * - Loading -> skeleton tile; error -> honest "Unavailable", never a number
 * - The rate is used as the 0-100 percent SQL already returned (no re-scaling)
 * - The count-up runs at most 400 ms, and not at all under reduced motion
 */

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionRateSummary } from "#hooks/api/use-owner-dashboard-financial";

const useCollectionRateMock = vi.hoisted(() => vi.fn());
const useReducedMotionMock = vi.hoisted(() => vi.fn(() => true));
const numberTickerMock = vi.hoisted(() =>
	vi.fn((props: { value: number }) => (
		<span data-testid="ticker">{props.value}</span>
	)),
);

vi.mock("#hooks/api/use-owner-dashboard-financial", () => ({
	useCollectionRate: useCollectionRateMock,
}));

vi.mock("#hooks/use-reduced-motion", () => ({
	useReducedMotion: useReducedMotionMock,
}));

vi.mock("#components/ui/number-ticker", () => ({
	NumberTicker: numberTickerMock,
}));

import { CollectionRateKpi } from "#components/ledger/collection-rate-kpi";

/** A month with every lease tracked: the graded state. */
function summary(
	patch: Partial<CollectionRateSummary> = {},
): CollectionRateSummary {
	return {
		scheduled: 2000,
		collected: 1900,
		rate: 95,
		trackedLeases: 4,
		untrackedLeases: 0,
		...patch,
	};
}

function mockResult(
	overrides: Partial<{
		data: CollectionRateSummary | undefined;
		isPending: boolean;
		isError: boolean;
	}> = {},
) {
	useCollectionRateMock.mockReturnValue({
		data: summary(),
		isPending: false,
		isError: false,
		...overrides,
	});
}

/** The state with no lease tracked this month. */
const NOTHING_TRACKED = summary({
	scheduled: 0,
	collected: 0,
	rate: 0,
	trackedLeases: 0,
	untrackedLeases: 3,
});

describe("CollectionRateKpi", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useReducedMotionMock.mockReturnValue(true);
		mockResult();
	});

	// The narrated label sits on the Stat div; a role-less div cannot be
	// named, so the KPI is a named group (66.2-39).
	it("exposes its narrated label on a named group", () => {
		render(<CollectionRateKpi />);
		expect(
			screen.getByRole("group", { name: /^Collection rate: 95%/ }),
		).toBeInTheDocument();
	});

	it("renders the Rent Roll's rate verbatim, graded, with a way to record payments", () => {
		// The demo account's December: $23,125 of $24,025, 16 of 16 tracked.
		mockResult({
			data: summary({
				scheduled: 24025,
				collected: 23125,
				rate: 96.3,
				trackedLeases: 16,
				untrackedLeases: 0,
			}),
		});
		render(<CollectionRateKpi />);

		expect(screen.getByText("Collection rate")).toBeInTheDocument();
		expect(screen.getByText("96.3%")).toBeInTheDocument();
		expect(screen.queryByText("9630%")).not.toBeInTheDocument();
		expect(screen.getByText("Excellent")).toBeInTheDocument();
		expect(
			screen.getByText("Collected ÷ due on tracked leases, this month"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Record payments in Leases" }),
		).toHaveAttribute("href", "/leases");
		expect(
			screen.getByTestId("collection-rate-kpi").getAttribute("aria-label"),
		).toBe(
			"Collection rate: 96.3%. Excellent. Collected divided by rent due on tracked leases, this month.",
		);
	});

	it("says Not enough data, not a grade, with rent tracked on 1 of 6 leases", () => {
		mockResult({
			data: summary({
				scheduled: 1000,
				collected: 1000,
				rate: 100,
				trackedLeases: 1,
				untrackedLeases: 5,
			}),
		});
		const view = render(<CollectionRateKpi />);

		expect(screen.getByText("100%")).toBeInTheDocument();
		const chip = view.container.querySelector("[data-slot=stat-trend]");
		expect(chip?.textContent).toBe("Not enough data");
		for (const grade of ["Excellent", "Good", "Fair", "Poor"]) {
			expect(screen.queryByText(grade)).not.toBeInTheDocument();
		}
		expect(
			screen.getByText("Rent tracked on 1 of 6 leases this month"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Track rent in Leases" }),
		).toHaveAttribute("href", "/leases");
		expect(
			screen.getByTestId("collection-rate-kpi").getAttribute("aria-label"),
		).toBe(
			"Collection rate: 100%. Not enough data: rent is tracked on 1 of 6 leases this month.",
		);
	});

	it.each([
		[4, 1, "Good"],
		[3, 1, "Not enough data"],
		[16, 0, "Good"],
		[12, 4, "Not enough data"],
	])(
		"grades %i tracked of %i more only at 80%%: %s",
		(tracked, untracked, chip) => {
			mockResult({
				data: summary({
					scheduled: 1000,
					collected: 900,
					rate: 90,
					trackedLeases: tracked,
					untrackedLeases: untracked,
				}),
			});
			const view = render(<CollectionRateKpi />);
			expect(
				view.container.querySelector("[data-slot=stat-trend]")?.textContent,
			).toBe(chip);
		},
	);

	it("shows no rate, never 0%, when nothing is due on the tracked leases", () => {
		mockResult({
			data: summary({
				scheduled: 0,
				collected: 0,
				rate: 0,
				trackedLeases: 5,
				untrackedLeases: 0,
			}),
		});
		const view = render(<CollectionRateKpi />);

		expect(screen.queryByText("0%")).not.toBeInTheDocument();
		expect(screen.getByText("—")).toHaveAttribute("aria-hidden", "true");
		expect(
			screen.getByText("No rent due on tracked leases this month"),
		).toBeInTheDocument();
		expect(view.container.querySelector("[data-slot=stat-trend]")).toBeNull();
		expect(screen.queryByRole("link")).toBeNull();
		expect(
			screen.getByTestId("collection-rate-kpi").getAttribute("aria-label"),
		).toBe("Collection rate: no rent due on tracked leases this month.");
	});

	it("puts the coverage first when too few leases are tracked and nothing is due", () => {
		// Tracking started mid-month on 1 of 6 leases, its rent in the opening
		// balance: the tile says too little is tracked, not just no rent due.
		mockResult({
			data: summary({
				scheduled: 0,
				collected: 0,
				rate: 0,
				trackedLeases: 1,
				untrackedLeases: 5,
			}),
		});
		const view = render(<CollectionRateKpi />);

		expect(screen.queryByText("0%")).not.toBeInTheDocument();
		expect(
			view.container.querySelector("[data-slot=stat-trend]")?.textContent,
		).toBe("Not enough data");
		expect(
			screen.getByText("Rent tracked on 1 of 6 leases this month"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Track rent in Leases" }),
		).toBeInTheDocument();
		expect(
			screen.getByTestId("collection-rate-kpi").getAttribute("aria-label"),
		).toBe(
			"Collection rate: no rent due. Not enough data: rent is tracked on 1 of 6 leases this month.",
		);
	});

	it("shows an honest 0% with the start-tracking helper when no lease is tracked", () => {
		mockResult({ data: NOTHING_TRACKED });
		const view = render(<CollectionRateKpi />);

		expect(screen.getByText("0%")).toBeInTheDocument();
		expect(
			screen.getByText("Start tracking rent to see your collection rate"),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Track rent in Leases" }),
		).toHaveAttribute("href", "/leases");
		expect(view.container.querySelector("[data-slot=stat-trend]")).toBeNull();
		const tile = screen.getByTestId("collection-rate-kpi");
		expect(tile.getAttribute("aria-label")).toBe(
			"Collection rate: 0%. No rent tracked yet.",
		);
		expect(tile.querySelector(".text-destructive")).toBeNull();
	});

	it("keeps a fractional rate at one decimal", () => {
		mockResult({ data: summary({ collected: 1690, rate: 84.5 }) });
		render(<CollectionRateKpi />);

		expect(screen.getByText("84.5%")).toBeInTheDocument();
	});

	it("offers no link once everything due is collected", () => {
		mockResult({ data: summary({ collected: 2000, rate: 100 }) });
		render(<CollectionRateKpi />);

		expect(screen.queryByRole("link")).toBeNull();
	});

	it.each([
		["Excellent", 98],
		["Good", 90],
		["Fair", 75],
		["Poor", 40],
	])(
		"states the %s band as a muted word, with no icon and no label strings",
		(band, rate) => {
			mockResult({ data: summary({ scheduled: 1000, collected: 500, rate }) });
			const view = render(<CollectionRateKpi />);

			expect(
				view.container.querySelector("[data-slot=stat-indicator]"),
			).toBeNull();
			expect(view.container.querySelector("svg")).toBeNull();
			const chip = view.container.querySelector("[data-slot=stat-trend]");
			expect(chip?.textContent).toBe(band);
			expect(chip).toHaveClass("text-muted-foreground");
			for (const placeholder of ["TARGET:", "[OK]", "WARNING:", "[DOWN]"]) {
				expect(view.container.textContent).not.toContain(placeholder);
			}
			expect(view.container.innerHTML).not.toMatch(
				/text-(success|info|warning|destructive)(\s|")/,
			);
		},
	);

	it.each([
		["loaded", { data: summary({ collected: 900, rate: 45 }) }],
		["pending", { data: undefined, isPending: true }],
		["failed", { data: undefined, isError: true }],
	] as const)("takes the row's tile classes when %s", (_state, result) => {
		mockResult(result);
		const view = render(<CollectionRateKpi className="row-tile-class" />);
		expect(view.container.firstElementChild).toHaveClass("row-tile-class");
	});

	it("renders a skeleton while pending and no number", () => {
		mockResult({ data: undefined, isPending: true });
		render(<CollectionRateKpi />);

		expect(
			screen.getByTestId("collection-rate-kpi-loading"),
		).toBeInTheDocument();
		expect(screen.queryByTestId("collection-rate-kpi")).not.toBeInTheDocument();
	});

	it("renders an honest unavailable state on error rather than a fabricated rate", () => {
		mockResult({ data: undefined, isError: true });
		render(<CollectionRateKpi />);

		expect(screen.getByText("Unavailable")).toBeInTheDocument();
		expect(screen.queryByText("0%")).not.toBeInTheDocument();
	});

	// NumberTicker has one count-up length, 400 ms, and takes none from a
	// caller (number-ticker.test.tsx pins it).
	it("counts up at the ticker's own length when motion is allowed (P2-11)", () => {
		useReducedMotionMock.mockReturnValue(false);
		mockResult({ data: summary({ collected: 1600, rate: 80 }) });
		render(<CollectionRateKpi />);

		expect(numberTickerMock).toHaveBeenCalled();
		const props = numberTickerMock.mock.calls.at(-1)?.[0];
		expect(props?.value).toBe(80);
		expect(props).not.toHaveProperty("duration");
		// The ticker owns the digits; the tile still renders the percent sign.
		expect(screen.getByTestId("collection-rate-kpi").textContent).toContain(
			"%",
		);
	});

	it("prints the final figure with no count-up under reduced motion (P2-11)", () => {
		mockResult({ data: summary({ collected: 1600, rate: 80 }) });
		render(<CollectionRateKpi />);

		expect(numberTickerMock).not.toHaveBeenCalled();
		expect(screen.getByText("80%")).toBeInTheDocument();
	});
});
