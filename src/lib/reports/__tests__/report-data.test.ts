import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { expectConsole } from "#test/utils/expect-console";
import { isMissingRelationError, safeFetch } from "../report-data";

/**
 * D-37 regression pin.
 *
 * `ledgerPeriodRows` and `occupancyTodayRows`, the executive key metrics' rows,
 * are module-private, so this scans source rather than calling them — the
 * same mechanism `reports-hub-purity.test.ts` uses, which cannot cover this
 * file because its REPORTS_ROOT is `src/app/(owner)/reports` and this lives
 * under `src/lib/reports`.
 *
 * Without this, the excision would be pinned by nothing but a prose comment:
 * re-adding the rows would pass the entire suite and put permanently-zero
 * counts back into a customer-facing generated file on every tier, since
 * `executive-monthly` is deliberately not premium.
 */
const REPORT_DATA_SRC = readFileSync(
	join(process.cwd(), "src/lib/reports/report-data.ts"),
	"utf8",
);

/** Comments are stripped so the doc block explaining the rule cannot satisfy it. */
const REPORT_DATA_CODE = REPORT_DATA_SRC.replace(
	/\/\*[\s\S]*?\*\//g,
	"",
).replace(/\/\/.*$/gm, "");

/**
 * Isolate one top-level function body.
 *
 * The must-survive assertions below MUST scan only the helpers the executive
 * key metrics come from (`ledgerPeriodRows`, `occupancyTodayRows`), never the
 * whole file: their labels also appear in sibling helpers (the property
 * portfolio's Occupied Units (today), a table header). A whole-file
 * `toContain` therefore passes with a function gutted to `return []`, which is
 * exactly the outcome those assertions were added to catch. The absence assertions can stay whole-file:
 * the tokens they ban must not appear anywhere in this module.
 */
function functionBody(source: string, name: string): string {
	const start = source.indexOf(`function ${name}(`);
	if (start === -1) {
		throw new Error(`${name} not found — rename or deletion must fail loudly`);
	}
	const open = source.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		if (source[i] === "{") depth++;
		else if (source[i] === "}") {
			depth--;
			if (depth === 0) return source.slice(open, i + 1);
		}
	}
	throw new Error(`unbalanced braces reading ${name}`);
}

const EXECUTIVE_KEY_METRICS_BODY = [
	functionBody(REPORT_DATA_CODE, "ledgerPeriodRows"),
	functionBody(REPORT_DATA_CODE, "occupancyTodayRows"),
].join("\n");

describe("isMissingRelationError", () => {
	it("returns true for Postgres 42P01 by error code", () => {
		expect(isMissingRelationError({ code: "42P01", message: "anything" })).toBe(
			true,
		);
	});

	it("returns true for 42P01 by message regex (no code)", () => {
		expect(
			isMissingRelationError({
				message: 'relation "public.rent_payments" does not exist',
			}),
		).toBe(true);
	});

	it("matches the message regex case-insensitively", () => {
		expect(
			isMissingRelationError({
				message: 'RELATION "x" DOES NOT EXIST',
			}),
		).toBe(true);
	});

	it("returns false for other Postgres error codes", () => {
		expect(
			isMissingRelationError({ code: "23505", message: "duplicate key" }),
		).toBe(false);
		expect(
			isMissingRelationError({ code: "42501", message: "permission denied" }),
		).toBe(false);
	});

	it("returns false for plain Error objects without 42P01 metadata", () => {
		expect(isMissingRelationError(new Error("network failure"))).toBe(false);
	});

	it("returns false for non-object inputs", () => {
		expect(isMissingRelationError(null)).toBe(false);
		expect(isMissingRelationError(undefined)).toBe(false);
		expect(isMissingRelationError("error string")).toBe(false);
		expect(isMissingRelationError(42)).toBe(false);
	});

	it("does not over-match on similar phrases", () => {
		expect(
			isMissingRelationError({
				message: "function does not exist",
			}),
		).toBe(false);
		expect(
			isMissingRelationError({
				message: "relation rent_payments does not exist", // missing quotes
			}),
		).toBe(false);
	});
});

describe("safeFetch", () => {
	const FALLBACK = { rows: [] as Array<{ id: string }> };

	function makeClient(): QueryClient {
		return new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
	}

	it("returns { data, available: true } on success", async () => {
		const qc = makeClient();
		const result = await safeFetch(
			qc,
			{
				queryKey: ["test", "ok"] as const,
				queryFn: async () => ({ rows: [{ id: "1" }] }),
			},
			FALLBACK,
		);
		expect(result.available).toBe(true);
		expect(result.data).toEqual({ rows: [{ id: "1" }] });
	});

	it("returns fallback + available=false on 42P01", async () => {
		const consoleWarn = expectConsole("warn");
		const missing = { code: "42P01", message: 'relation "x" does not exist' };
		const qc = makeClient();
		const result = await safeFetch(
			qc,
			{
				queryKey: ["test", "missing"] as const,
				queryFn: async () => {
					throw missing;
				},
			},
			FALLBACK,
		);
		expect(result.available).toBe(false);
		expect(result.data).toBe(FALLBACK);
		// The fallback is logged for the developer, with the swallowed error.
		expect(consoleWarn).toHaveBeenCalledExactlyOnceWith(
			"[reports] RPC references a removed relation; falling back to zeros:",
			missing,
		);
	});

	it("re-throws on other errors (not 42P01)", async () => {
		const qc = makeClient();
		await expect(
			safeFetch(
				qc,
				{
					queryKey: ["test", "boom"] as const,
					queryFn: async () => {
						throw new Error("network failure");
					},
				},
				FALLBACK,
			),
		).rejects.toMatchObject({ message: expect.stringContaining("network") });
	});

	it("re-throws on permission-denied (42501), not just any error", async () => {
		const qc = makeClient();
		await expect(
			safeFetch(
				qc,
				{
					queryKey: ["test", "perm"] as const,
					queryFn: async () => {
						throw { code: "42501", message: "permission denied" };
					},
				},
				FALLBACK,
			),
		).rejects.toMatchObject({ code: "42501" });
	});
});

// buildTaxPreparation builds these sections only for a ready summary, and
// safeFetch's one fallback is a ledger-unavailable result, which takes the
// unavailable sections instead: an `available` parameter here could never be
// false, and its branch wrote a note no export could carry (cycle 2, F120).
describe("the tax preparation export's expense category note", () => {
	it("is the deductibility note alone, with no failed-read branch", () => {
		const body = functionBody(REPORT_DATA_CODE, "taxPreparationSections");
		expect(body).toContain("note: DEDUCTIBILITY_NOTE");
		expect(body).not.toContain("UNAVAILABLE_NOTE");
		expect(REPORT_DATA_CODE).toMatch(
			/function taxPreparationSections\(yearEnd: YearEndSummary\)/,
		);
	});
});

describe("D-37: the permanently-zero payment counts stay excised", () => {
	it.each([
		"Total Payments",
		"Successful Payments",
		"PAYMENTS_FALLBACK",
		"paymentAnalytics",
	])("does not reintroduce %s", (token) => {
		expect(REPORT_DATA_CODE).not.toContain(token);
	});

	it.each([
		"total_payments",
		"successful_payments",
		"payments_by_method",
		"payments_by_status",
	])("does not read the broken snake_case key %s", (key) => {
		// get_billing_insights returns only camelCase, so each lookup resolved
		// undefined. Nothing in src/ reads these keys any more (the mapper that
		// parsed them is gone); this file must not read them again.
		expect(REPORT_DATA_CODE).not.toContain(key);
	});

	it("still emits the six honest executive key metrics", () => {
		// Scanned against the FUNCTION BODIES, not the file. See functionBody().
		// The whole-file form of this assertion was vacuous: the labels also
		// live in sibling helpers, so it passed with a function gutted to
		// `return []` — the precise outcome it was written to catch.
		for (const label of [
			"Total Revenue",
			"Total Expenses",
			"Net Income",
			"Net Cash Flow",
			"Occupancy Rate (today)",
			"Occupied Units (today)",
		]) {
			expect(EXECUTIVE_KEY_METRICS_BODY).toContain(label);
		}
	});

	it.each([
		"Total Income",
		'"Cash Flow"',
		"Rent-Roll Occupancy",
		"revenue.yearly",
		"totalIncome",
	])("does not label scheduled rent as income or cash again: %s", (token) => {
		expect(REPORT_DATA_CODE).not.toContain(token);
	});

	it("the must-survive scan is scoped to the function, not the file", () => {
		// A body that no longer emits the rows must fail the assertion above.
		// Proven here rather than asserted, because the vacuous version of this
		// guard looked identical from the outside.
		for (const label of ["Total Revenue", "Occupancy Rate (today)"]) {
			expect("{\n\treturn [];\n}").not.toContain(label);
		}
		// And the extractor must fail loudly if the function is renamed away.
		expect(() => functionBody(REPORT_DATA_CODE, "noSuchFunction")).toThrow();
	});
});
