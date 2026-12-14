/**
 * FIX-01: the Terms tab printed a lone "0" under "Pets: Not Allowed". The
 * Utilities guard was `(a?.length || b?.length) && …`: with both lists empty
 * that is `0 || 0`, the number 0, and React renders a number. A JSX guard is
 * a boolean here, and the scan below keeps the `?.length ||` and bare
 * `.length &&` operands out of the whole lease detail tree.
 *
 * The Details tab's unit line wrote " bed,  bath" for a unit with neither
 * count; it now writes only the parts that exist.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Lease } from "#types/core";
import { LeaseDetailsTab } from "../lease-details-tab";
import { LeaseTermsTab } from "../lease-terms-tab";

const DETAIL_DIR = join(process.cwd(), "src", "components", "leases", "detail");

const ZERO_TERMS: Lease = {
	...DEFAULT_LEASE,
	utilities_included: [],
	tenant_responsible_utilities: [],
	pets_allowed: false,
	pet_deposit: 0,
	pet_rent: 0,
	late_fee_amount: 0,
	grace_period_days: 0,
	max_occupants: null,
};

/** Every text node in `root` whose trimmed value is exactly "0". */
function zeroTextNodes(root: HTMLElement): Text[] {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const zeros: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (node.nodeValue?.trim() === "0") zeros.push(node as Text);
	}
	return zeros;
}

describe("the Terms tab with empty and zero terms", () => {
	it("prints no 0 and no Utilities section when both lists are empty", () => {
		const { container } = render(<LeaseTermsTab lease={ZERO_TERMS} />);
		expect(zeroTextNodes(container)).toEqual([]);
		expect(screen.queryByText("Utilities")).toBeNull();
		expect(screen.getByText("Not Allowed")).toBeInTheDocument();
	});

	it("prints no 0 and no Utilities section for a null list and an empty one", () => {
		const { container } = render(
			<LeaseTermsTab lease={{ ...ZERO_TERMS, utilities_included: null }} />,
		);
		expect(zeroTextNodes(container)).toEqual([]);
		expect(screen.queryByText("Utilities")).toBeNull();
	});

	it("shows only the list that has entries", () => {
		render(
			<LeaseTermsTab
				lease={{ ...ZERO_TERMS, utilities_included: ["water"] }}
			/>,
		);
		expect(screen.getByText("Utilities")).toBeInTheDocument();
		expect(screen.getByText("Included in Rent")).toBeInTheDocument();
		expect(screen.queryByText("Tenant Responsible")).toBeNull();
	});

	it("still prints a real zero figure, inside its own card", () => {
		const { container } = render(
			<LeaseTermsTab lease={{ ...ZERO_TERMS, max_occupants: 0 }} />,
		);
		const card = screen.getByText("Max Occupants").closest("div");
		expect(card).not.toBeNull();
		const zeros = zeroTextNodes(container);
		expect(zeros).toHaveLength(1);
		expect(card?.contains(zeros[0] ?? null)).toBe(true);
	});
});

describe("JSX guards in the lease detail tree", () => {
	it("never use a numeric length as the left operand", () => {
		const files = readdirSync(DETAIL_DIR).filter(
			(name) => name.endsWith(".tsx") && !/\.(test|spec)\.tsx$/.test(name),
		);
		expect(files.length).toBeGreaterThan(0);
		const offenders = files.filter((name) => {
			const source = readFileSync(join(DETAIL_DIR, name), "utf8");
			return (
				/\?\.length\s*\|\|/.test(source) ||
				/\{\s*\(?\s*[\w.?]+\.length\s*&&/.test(source)
			);
		});
		expect(offenders).toEqual([]);
	});
});

describe("the Details tab's unit line", () => {
	function renderUnit(unit: {
		bedrooms: number | null;
		bathrooms: number | null;
		square_feet: number | null;
	}) {
		return render(
			<LeaseDetailsTab
				lease={DEFAULT_LEASE}
				tenant={null}
				unit={{ unit_number: "4B", property_id: "property-1", ...unit }}
			/>,
		);
	}

	it("writes both counts in agreement with their nouns", () => {
		renderUnit({ bedrooms: 2, bathrooms: 1, square_feet: null });
		expect(screen.getByText("2 beds, 1 bath")).toBeInTheDocument();
	});

	it("writes nothing about rooms when neither count is known", () => {
		renderUnit({ bedrooms: null, bathrooms: null, square_feet: 900 });
		expect(screen.queryByText(/\bbeds?\b|\bbaths?\b/)).toBeNull();
		expect(screen.getByText("900 sq ft")).toBeInTheDocument();
	});

	it("writes only the count that is known", () => {
		renderUnit({ bedrooms: 3, bathrooms: null, square_feet: null });
		expect(screen.getByText("3 beds")).toBeInTheDocument();
		expect(screen.queryByText(/\bbaths?\b/)).toBeNull();
	});

	it("drops the line when nothing about the unit is known", () => {
		renderUnit({ bedrooms: null, bathrooms: null, square_feet: null });
		expect(screen.getByText("Unit 4B").nextElementSibling).toBeNull();
	});
});
