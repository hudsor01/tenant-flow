/**
 * @vitest-environment jsdom
 * QA 2026-11-28 S-01: toolbar filters and searches draw the one 44px control.
 *
 * NativeSelect is the 44px, rounded-md, 3px ring-ring native select the
 * toolbars' status and type filters render through; every toolbar search is
 * the Input primitive at its default size, with no height or radius override
 * and no raw `<input>` (they drew 36-40px at 4, 8 and 12px radii with a
 * focus:ring-primary/20 ring under WCAG 1.4.11's 3:1).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NativeSelect } from "#components/ui/native-select";
import { render } from "#test/utils/test-render";

const TOOLBARS = [
	"src/components/tenants/tenant-toolbar.tsx",
	"src/components/leases/table/leases-table-toolbar.tsx",
	"src/components/maintenance/maintenance-view-tabs.tsx",
	"src/components/properties/property-toolbar.tsx",
	"src/components/dashboard/components/portfolio-data-table-toolbar.tsx",
	"src/app/(owner)/reports/expenses/_components/expense-table.tsx",
	"src/components/maintenance/vendors-page.client.tsx",
];

describe("NativeSelect", () => {
	it("draws the 44px rounded-md control with the 3px ring-ring focus ring", () => {
		render(
			<NativeSelect aria-label="Filter by status" defaultValue="all">
				<option value="all">All</option>
			</NativeSelect>,
		);
		const select = screen.getByRole("combobox", { name: "Filter by status" });
		expect(select).toHaveClass(
			"h-11",
			"rounded-md",
			"focus-visible:ring-[3px]",
			"focus-visible:ring-ring",
			"outline-none",
		);
		expect(
			[...select.classList].filter((c) => c.includes("ring-primary")),
		).toEqual([]);
	});
});

describe("toolbar controls", () => {
	it.each(TOOLBARS)(
		"%s renders no raw input or select and no control size override",
		(file) => {
			const source = readFileSync(join(process.cwd(), file), "utf8");
			expect(source).not.toMatch(/<input\b/);
			expect(source).not.toMatch(/<select\b/);
			expect(source).not.toMatch(/inputSize="sm"/);
			const inputs = [...source.matchAll(/<Input\b[\s\S]*?\/>/g)];
			expect(inputs.length).toBeGreaterThan(0);
			for (const match of inputs) {
				expect(match[0]).not.toMatch(/\b(h-\d+|rounded-\w+)\b/);
			}
		},
	);
});
