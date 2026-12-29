/**
 * @vitest-environment jsdom
 * The year-end page's Download CSV and Download PDF keep their tab stops and
 * say why they are off (66.2-39 fix round 3, OD-12 for every report export
 * that can be off).
 *
 * Both were natively disabled with no reason: no tab stop for a keyboard
 * user, and nothing to tell a screen-reader user why, with the ledger totals
 * unavailable or a year with nothing recorded. They now use the statements'
 * pattern: aria-disabled, an sr-only reason they are described by, and the
 * click ignored while off.
 */
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";
import { render } from "#test/utils/test-render";
import type { YearEndResult } from "#types/reports";

const { yearEnd, downloadPdfMock } = vi.hoisted(() => ({
	yearEnd: {
		current: { data: undefined, isLoading: false } as {
			data: YearEndResult | undefined;
			isLoading: boolean;
		},
	},
	downloadPdfMock: vi.fn(),
}));
vi.mock("#hooks/api/use-reports", () => ({
	useYearEndSummary: () => yearEnd.current,
}));
vi.mock("#hooks/api/use-report-mutations", () => ({
	useDownloadYearEndPdf: () => ({ mutate: downloadPdfMock, isPending: false }),
}));

import YearEndReportsPage from "#app/(owner)/reports/year-end/page";

const YEAR = new Date().getFullYear();

function renderYear(result: YearEndResult) {
	downloadPdfMock.mockReset();
	yearEnd.current = { data: result, isLoading: false };
	render(<YearEndReportsPage />);
	return {
		csv: screen.getByRole("button", { name: "Download CSV" }),
		pdf: screen.getByRole("button", {
			name: "Download PDF of the year-end report",
		}),
	};
}

describe("the year-end downloads", () => {
	it("say the ledger totals are unavailable, keeping their tab stops", () => {
		const { csv, pdf } = renderYear({ status: "ledger-unavailable" });
		const reason =
			"The rent ledger totals the year-end report is built on aren't available yet.";
		expectUnavailable(csv, { reason });
		expectUnavailable(pdf, { reason, handler: downloadPdfMock });
		fireEvent.click(csv);
		expect(downloadPdfMock).not.toHaveBeenCalled();
	});

	// One reason, computed by the page, turns both off: the CSV stayed on and
	// downloaded a file of $0 rows while the PDF said there was nothing to
	// download (QA 2026-11-28 L-09).
	it("say why there is no CSV or PDF for a year with nothing recorded", () => {
		const { csv, pdf } = renderYear({
			status: "ready",
			summary: {
				year: YEAR,
				rentReceived: 0,
				depositsKept: 0,
				operatingExpenses: 0,
				netIncome: 0,
				byProperty: [],
				expenseByCategory: [],
			},
		});
		const reason = `No income or expenses recorded for ${YEAR}.`;
		const createObjectURL = vi.spyOn(URL, "createObjectURL");
		expectUnavailable(csv, { reason });
		expectUnavailable(pdf, { reason, handler: downloadPdfMock });
		fireEvent.click(csv);
		expect(createObjectURL).not.toHaveBeenCalled();
		expect(downloadPdfMock).not.toHaveBeenCalled();
		createObjectURL.mockRestore();
	});

	it("download a year with figures", () => {
		const { csv, pdf } = renderYear({
			status: "ready",
			summary: {
				year: YEAR,
				rentReceived: 12000,
				depositsKept: 0,
				operatingExpenses: 760.5,
				netIncome: 11239.5,
				byProperty: [],
				expenseByCategory: [],
			},
		});
		for (const button of [csv, pdf]) {
			expectAvailable(button);
			expect(button).not.toHaveAttribute("aria-describedby");
		}
		expectAvailable(pdf, downloadPdfMock);
		expect(downloadPdfMock).toHaveBeenCalledWith(YEAR);
	});
});
