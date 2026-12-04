/**
 * D-31 / V-06 (Phase 66.4, EXP-06): a property expense is counted exactly
 * once by the expense readers, and never shows up for another owner.
 *
 * Owner A records one property expense (no unit, no maintenance request,
 * category utilities, a distinctive amount) inside a fixed past window. The
 * file reads both readers for that window BEFORE and AFTER the insert and
 * asserts the exact difference, not a lower bound:
 *   - get_expense_summary: total_amount rises by exactly the amount, and
 *     `categories` holds `utilities` exactly once, its amount up by exactly
 *     the amount (category slugs since M4, D-27);
 *   - get_financial_overview: overview.total_expenses rises by exactly the
 *     amount, and no lease row gains it (a unit-less expense is attributed
 *     to no lease, D-24).
 * Measuring differences keeps the proof exact even if owner A already has
 * expenses in the window (a leftover row from an aborted run, say).
 *
 * Owner B: calling either reader with p_user_id = A is refused by the body's
 * guard (`p_user_id != auth.uid()` -> bare RAISE, SQLSTATE P0001, "Access
 * denied: cannot request data for another user"), and B's own figures for the
 * same window do not move when A records the expense.
 *
 * p_today is the local calendar day (formatLocalYmd), as the app sends it
 * (66.3.1 owner-local day; the body bounds it with owner_local_day).
 *
 * NEEDS M4 (`_expense_readers`, applied in 66.4 plan 21) and M1 before it:
 * before M4 the readers join through maintenance_requests and a property
 * expense is invisible to them, so the deltas read 0 and this file fails.
 *
 * RUNS AGAINST PRODUCTION with the synthetic owners only. Every row created
 * here is deleted in afterAll.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatLocalYmd } from "#lib/formatters/date";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const EXPENSE_AMOUNT = 123.45;
const WINDOW_START = "2025-02-01";
const WINDOW_END = "2025-02-28";
const EXPENSE_DATE = "2025-02-14";
const CATEGORY = "utilities";

interface ReaderFigures {
	summaryTotal: number;
	utilitiesEntries: number;
	utilitiesAmount: number;
	overviewTotal: number;
	leaseExpenses: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number {
	const n = typeof value === "string" ? Number(value) : value;
	if (typeof n !== "number" || !Number.isFinite(n)) {
		throw new Error(`expected a numeric value, got ${JSON.stringify(value)}`);
	}
	return n;
}

/** Cents, so 0.1 + 0.2 style float noise cannot fail an exact comparison. */
function cents(value: number): number {
	return Math.round(value * 100);
}

async function readFigures(
	client: SupabaseClient,
	ownerId: string,
): Promise<ReaderFigures> {
	const args = {
		p_user_id: ownerId,
		p_start_date: WINDOW_START,
		p_end_date: WINDOW_END,
		p_today: formatLocalYmd(new Date()),
	};

	const summary = await client.rpc("get_expense_summary", args);
	expect(summary.error).toBeNull();
	if (!isRecord(summary.data)) throw new Error("summary is not an object");
	const categories = summary.data["categories"];
	if (!Array.isArray(categories)) throw new Error("categories is not an array");
	const utilities = categories.filter(
		(c): c is Record<string, unknown> =>
			isRecord(c) && c["category"] === CATEGORY,
	);

	const overview = await client.rpc("get_financial_overview", args);
	expect(overview.error).toBeNull();
	if (!isRecord(overview.data)) throw new Error("overview is not an object");
	const totals = overview.data["overview"];
	if (!isRecord(totals)) throw new Error("overview.overview is not an object");
	const profitability = overview.data["lease_profitability"];
	if (!isRecord(profitability))
		throw new Error("lease_profitability is not an object");
	const leases = profitability["leases"];
	if (!Array.isArray(leases)) throw new Error("leases is not an array");

	return {
		summaryTotal: toNumber(summary.data["total_amount"]),
		utilitiesEntries: utilities.length,
		utilitiesAmount: utilities.reduce(
			(sum, c) => sum + toNumber(c["amount"]),
			0,
		),
		overviewTotal: toNumber(totals["total_expenses"]),
		leaseExpenses: leases.reduce(
			(sum: number, row: unknown) =>
				sum + (isRecord(row) ? toNumber(row["expenses"]) : 0),
			0,
		),
	};
}

describe("Expense readers count a property expense once (66.4 D-31)", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;

	let property: { id: string } | null = null;
	let expense: { id: string } | null = null;

	let beforeA: ReaderFigures;
	let afterA: ReaderFigures;
	let beforeB: ReaderFigures;
	let afterB: ReaderFigures;

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);
		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		const {
			data: { user: userB },
		} = await clientB.auth.getUser();
		ownerAId = userA!.id;
		ownerBId = userB!.id;

		const { data: p, error: pErr } = await clientA
			.from("properties")
			.insert({
				name: "Expense Readers Test Property A",
				address_line1: "1 Readers St",
				city: "Testville",
				state: "TX",
				postal_code: "00000",
				country: "US",
				property_type: "single_family",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(pErr).toBeNull();
		property = p ? { id: p.id as string } : null;
		expect(property, "property fixture failed").not.toBeNull();

		beforeA = await readFigures(clientA, ownerAId);
		beforeB = await readFigures(clientB, ownerBId);

		const { data: e, error: eErr } = await clientA
			.from("expenses")
			.insert({
				owner_user_id: ownerAId,
				property_id: property!.id,
				category: CATEGORY,
				vendor_name: "Expense Readers utility",
				amount: EXPENSE_AMOUNT,
				expense_date: EXPENSE_DATE,
			})
			.select("id")
			.single();
		expense = e ? { id: e.id as string } : null;
		expect(eErr).toBeNull();
		expect(expense, "expense fixture failed").not.toBeNull();

		afterA = await readFigures(clientA, ownerAId);
		afterB = await readFigures(clientB, ownerBId);
	});

	afterAll(async () => {
		if (expense) await clientA.from("expenses").delete().eq("id", expense.id);
		if (property)
			await clientA.from("properties").delete().eq("id", property.id);
	});

	it("get_expense_summary total rises by exactly the expense amount", () => {
		expect(cents(afterA.summaryTotal - beforeA.summaryTotal)).toBe(
			cents(EXPENSE_AMOUNT),
		);
	});

	it("get_expense_summary lists the utilities category once, up by exactly the amount", () => {
		expect(afterA.utilitiesEntries).toBe(1);
		expect(cents(afterA.utilitiesAmount - beforeA.utilitiesAmount)).toBe(
			cents(EXPENSE_AMOUNT),
		);
	});

	it("get_financial_overview total_expenses rises by exactly the expense amount", () => {
		expect(cents(afterA.overviewTotal - beforeA.overviewTotal)).toBe(
			cents(EXPENSE_AMOUNT),
		);
	});

	it("a unit-less property expense is attributed to no lease (D-24)", () => {
		expect(cents(afterA.leaseExpenses - beforeA.leaseExpenses)).toBe(0);
	});

	it("owner B's own figures do not move when owner A records an expense", () => {
		expect(cents(afterB.summaryTotal - beforeB.summaryTotal)).toBe(0);
		expect(cents(afterB.utilitiesAmount - beforeB.utilitiesAmount)).toBe(0);
		expect(cents(afterB.overviewTotal - beforeB.overviewTotal)).toBe(0);
	});

	it("owner B calling get_expense_summary for owner A is refused (P0001)", async () => {
		const { data, error } = await clientB.rpc("get_expense_summary", {
			p_user_id: ownerAId,
			p_start_date: WINDOW_START,
			p_end_date: WINDOW_END,
			p_today: formatLocalYmd(new Date()),
		});
		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("P0001");
		expect(error!.message).toMatch(/access denied/i);
	});

	it("owner B calling get_financial_overview for owner A is refused (P0001)", async () => {
		const { data, error } = await clientB.rpc("get_financial_overview", {
			p_user_id: ownerAId,
			p_start_date: WINDOW_START,
			p_end_date: WINDOW_END,
			p_today: formatLocalYmd(new Date()),
		});
		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("P0001");
		expect(error!.message).toMatch(/access denied/i);
	});

	it("owner B can neither read nor change the expense row", async () => {
		const { data, error } = await clientB
			.from("expenses")
			.select("id")
			.eq("id", expense!.id);
		expect(error).toBeNull();
		expect(data).toEqual([]);

		const { data: updated, error: updateError } = await clientB
			.from("expenses")
			.update({ amount: 999 })
			.eq("id", expense!.id)
			.select("id");
		expect(updateError).toBeNull();
		expect(updated).toEqual([]);

		const { data: still } = await clientA
			.from("expenses")
			.select("amount")
			.eq("id", expense!.id)
			.single();
		expect(cents(toNumber(still?.amount))).toBe(cents(EXPENSE_AMOUNT));
	});
});
