/**
 * @vitest-environment jsdom
 * ReportExportButton's optional label, icon and pending state (Phase 66.5
 * UI-12). The three statement headers pass none of them and keep "Export"
 * with the Download icon; the rent roll passes "Export CSV" / "Export PDF"
 * with their own icons and shows "Exporting..." while its PDF builds.
 */

import { fireEvent, screen } from "@testing-library/react";
import { FileSpreadsheet } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { ReportExportButton } from "#app/(owner)/reports/report-export-button";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";
import { expectLabelInName } from "#test/utils/label-in-name";
import { render } from "#test/utils/test-render";

/** The lucide class a rendered icon carries, e.g. `lucide-download`. */
function iconClass(button: HTMLElement): string | undefined {
	const svg = button.querySelector("svg");
	return svg
		?.getAttribute("class")
		?.split(/\s+/)
		.find((c) => {
			return c.startsWith("lucide-") && c !== "lucide-icon";
		});
}

describe("ReportExportButton", () => {
	it("defaults to Export with the Download icon", () => {
		const onExport = vi.fn();
		render(<ReportExportButton onExport={onExport} unavailableReason={null} />);
		const button = screen.getByRole("button", { name: "Export" });
		expect(iconClass(button)).toBe("lucide-download");
		expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
		expectAvailable(button, onExport);
	});

	it("names itself by its label and draws the given icon", () => {
		const onExport = vi.fn();
		render(
			<ReportExportButton
				onExport={onExport}
				unavailableReason={null}
				label="Export CSV"
				icon={FileSpreadsheet}
			/>,
		);
		const button = screen.getByRole("button", { name: "Export CSV" });
		expectLabelInName(button);
		expect(iconClass(button)).toBe("lucide-file-spreadsheet");
		expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
		expectAvailable(button, onExport);
	});

	it("keeps the tab stop, describes the reason and ignores clicks when unavailable", () => {
		const onExport = vi.fn();
		render(
			<ReportExportButton
				onExport={onExport}
				unavailableReason="There's nothing to export for this month."
				label="Export CSV"
				icon={FileSpreadsheet}
			/>,
		);
		const button = screen.getByRole("button", { name: "Export CSV" });
		expectUnavailable(button, {
			reason: "There's nothing to export for this month.",
			handler: onExport,
		});
		const reasonId = button.getAttribute("aria-describedby");
		expect(reasonId).toBeTruthy();
		const reason = document.getElementById(reasonId ?? "");
		expect(reason).toHaveClass("sr-only");
		expect(reason).toHaveTextContent(
			"There's nothing to export for this month.",
		);
	});

	it("shows Exporting... with a spinner and ignores clicks while pending", () => {
		const onExport = vi.fn();
		render(
			<ReportExportButton
				onExport={onExport}
				unavailableReason={null}
				label="Export PDF"
				pending
			/>,
		);
		expect(screen.queryByRole("button", { name: "Export PDF" })).toBeNull();
		const button = screen.getByRole("button", { name: "Exporting..." });
		expect(iconClass(button)).toBe("lucide-loader-circle");
		expect(button.querySelector("svg")).toHaveClass("animate-spin");
		expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
		// aria-disabled stays driven by unavailableReason alone.
		expect(button).not.toHaveAttribute("aria-disabled");
		fireEvent.click(button);
		expect(onExport).not.toHaveBeenCalled();
	});
});
