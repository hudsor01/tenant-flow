/**
 * @vitest-environment jsdom
 * QA 2026-11-29 F16: the Overview/Insights tabs sat above the page title,
 * which lived inside the Overview tab (so Insights had no h1). The header now
 * sits above the tabs, as on the other list pages.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PropertiesPage from "#app/(owner)/properties/page";
import { DEFAULT_PROPERTY } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";

vi.mock("#components/properties/properties", () => ({
	Properties: () => <p>property list</p>,
}));
vi.mock("#components/bulk-import/bulk-import-dialog", () => ({
	BulkImportDialog: () => null,
}));
vi.mock("@tanstack/react-query", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@tanstack/react-query")>();
	return {
		...actual,
		useQuery: () => ({
			data: {
				data: [
					{ ...DEFAULT_PROPERTY, id: "p1", name: "Maple Court", units: [] },
				],
				total: 1,
			},
			isLoading: false,
			error: null,
		}),
	};
});

describe("the properties page header", () => {
	it("sits above the tabs", () => {
		render(<PropertiesPage />);
		const heading = screen.getByRole("heading", {
			level: 1,
			name: "Properties",
		});
		const tabs = screen.getByRole("tablist");
		expect(
			heading.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
	});
});
