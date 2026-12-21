/**
 * The printed work order names the request's vendor and how to reach them.
 * It printed `assigned_to`, a user id nothing writes, under "Assigned to".
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_MAINTENANCE_REQUEST } from "#test/utils/test-data";
import { expenseLines } from "../maintenance-utils";
import { buildWorkOrderHtml, workOrderExpenses } from "../work-order-template";

const ASSIGNED_TO = "9d9d9d9d-0000-4000-8000-00000000dead";

function workOrder(
	vendor: { name: string; phone: string | null; email: string | null } | null,
) {
	return buildWorkOrderHtml({
		request: { ...DEFAULT_MAINTENANCE_REQUEST, assigned_to: ASSIGNED_TO },
		propertyName: "Maple Court",
		unitNumber: "4B",
		vendor,
		expenses: [],
		totalExpenses: "$0.00",
	});
}

describe("the work order's vendor", () => {
	it("names the vendor and how to reach them", () => {
		const html = workOrder({
			name: "Ace Plumbing",
			phone: "(555) 010-2000",
			email: "jobs@aceplumbing.example",
		});
		expect(html).toContain(">Vendor<");
		expect(html).toContain("Ace Plumbing");
		expect(html).toContain("(555) 010-2000 · jobs@aceplumbing.example");
		expect(html).not.toContain(ASSIGNED_TO);
		expect(html).not.toContain("Assigned to");
	});

	it("prints a phone saved as bare digits as people read it", () => {
		const html = workOrder({
			name: "Ace Plumbing",
			phone: "9405550126",
			email: null,
		});
		expect(html).toContain(">(940) 555-0126<");
	});

	it("prints a dash for a missing vendor or contact", () => {
		const none = workOrder(null);
		expect(none).toMatch(/>Vendor<\/div>\s*<div class="field-value">—</);
		expect(none).toMatch(
			/>Vendor contact<\/div>\s*<div class="field-value">—</,
		);
		const noEmail = workOrder({
			name: "Ace Plumbing",
			phone: "(555) 010-2000",
			email: null,
		});
		expect(noEmail).toContain(">(555) 010-2000<");
	});

	it("escapes the vendor's name", () => {
		const html = workOrder({
			name: "<b>Ace</b> & Sons",
			phone: null,
			email: null,
		});
		expect(html).toContain("&lt;b&gt;Ace&lt;/b&gt; &amp; Sons");
		expect(html).not.toContain("<b>Ace</b>");
	});
});

// 66.4-22 review cycle 28: each expense prints its category and its payee as
// the Expenses card shows them, "No payee recorded" for none.
describe("the work order's expenses", () => {
	it("prints each expense's date, category, payee, description and amount", () => {
		const html = buildWorkOrderHtml({
			request: DEFAULT_MAINTENANCE_REQUEST,
			propertyName: "Maple Court",
			unitNumber: "4B",
			vendor: null,
			expenses: workOrderExpenses(
				expenseLines([
					{
						id: "00000000-0000-4000-8000-0000000000e1",
						amount: 210.5,
						description: "Water heater",
						expense_date: "2026-11-15",
						vendor_name: "ABC Plumbing",
						category: "repairs",
						maintenance_request_id: DEFAULT_MAINTENANCE_REQUEST.id,
						status: "active",
						created_at: null,
					},
					{
						id: "00000000-0000-4000-8000-0000000000e2",
						amount: 40,
						description: null,
						expense_date: "2026-11-16",
						vendor_name: null,
						category: "supplies",
						maintenance_request_id: DEFAULT_MAINTENANCE_REQUEST.id,
						status: "active",
						created_at: null,
					},
				]),
			),
			totalExpenses: "$250.50",
		});
		expect(html).toContain(
			"<th>Date</th><th>Category</th><th>Payee</th><th>Description</th>",
		);
		expect(html).toMatch(
			/<td>November 15, 2026<\/td>\s*<td>Repairs<\/td>\s*<td>ABC Plumbing<\/td>\s*<td>Water heater<\/td>\s*<td style="text-align:right;">\$210\.50<\/td>/,
		);
		expect(html).toMatch(
			/<td>Supplies<\/td>\s*<td>No payee recorded<\/td>\s*<td>—<\/td>/,
		);
		expect(html).not.toContain(">Vendor</td>");
		expect(html).toContain('<td colspan="4">Total</td>');
	});
});
