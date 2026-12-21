/**
 * Pin the `get_collection_rate` boundary mapper (LEDGER-08, D-00, D-08, fix
 * list P0-2).
 *
 * `scheduled` / `collected` are DOLLARS and `rate` is already a 0-100 percent
 * from SQL. The mapper coerces and nothing else — any scaling here would be the
 * v8.0 MONEY-01/02 hundredfold bug reappearing on the dashboard KPI. It also
 * reads the roll's lease counts, and refuses a row that breaks the definition
 * (more collected than due, a rate outside 0 to 100): the body before P0-2
 * could return either, and the tile graded them.
 */

import { describe, expect, it } from "vitest";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { mapCollectionRateRow } from "#hooks/api/use-owner-dashboard-financial";
import { escapeRegExp } from "#test/utils/regexp-source";

/** A row as get_collection_rate returns it, with `patch` applied. */
function row(patch: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		scheduled: 1000,
		collected: 900,
		rate: 90,
		tracked_leases: 4,
		untracked_leases: 1,
		...patch,
	};
}

describe("mapCollectionRateRow", () => {
	it("reads numeric-as-string dollars without scaling them", () => {
		expect(
			mapCollectionRateRow(
				row({ scheduled: "1500.00", collected: "1200.50", rate: "80.0" }),
			),
		).toEqual({
			scheduled: 1500,
			collected: 1200.5,
			rate: 80,
			trackedLeases: 4,
			untrackedLeases: 1,
		});
	});

	it("does not multiply the already-percent rate", () => {
		const mapped = mapCollectionRateRow(
			row({ scheduled: 2000, collected: 1900, rate: 95 }),
		);
		expect(mapped.rate).toBe(95);
		expect(mapped.rate).not.toBe(9500);
	});

	it("keeps an honest zero when nothing is due", () => {
		expect(
			mapCollectionRateRow(
				row({
					scheduled: 0,
					collected: 0,
					rate: 0,
					tracked_leases: 0,
					untracked_leases: 0,
				}),
			),
		).toEqual({
			scheduled: 0,
			collected: 0,
			rate: 0,
			trackedLeases: 0,
			untrackedLeases: 0,
		});
	});

	it("maps the roll's tracked and untracked lease counts", () => {
		const mapped = mapCollectionRateRow(
			row({ tracked_leases: 16, untracked_leases: 0 }),
		);
		expect(mapped.trackedLeases).toBe(16);
		expect(mapped.untrackedLeases).toBe(0);
	});

	it.each([
		"scheduled",
		"collected",
		"rate",
		"tracked_leases",
		"untracked_leases",
	])("throws when '%s' is missing rather than reading it as zero", (field) => {
		const raw = row();
		delete raw[field];
		expect(() => mapCollectionRateRow(raw)).toThrow(
			new RegExp(`'${escapeRegExp(field)}'`),
		);
	});

	it("throws on a non-finite value", () => {
		expect(() => mapCollectionRateRow(row({ scheduled: "abc" }))).toThrow(
			/scheduled/,
		);
	});

	it.each([
		["a negative count", { tracked_leases: -1 }, /'tracked_leases'/],
		["a fractional count", { untracked_leases: 1.5 }, /'untracked_leases'/],
		["a count as a string", { tracked_leases: "4" }, /'tracked_leases'/],
	])("throws on %s", (_case, patch, message) => {
		expect(() => mapCollectionRateRow(row(patch))).toThrow(message);
	});

	it("throws on the old body's row: more collected than due, a rate of 200", () => {
		// What get_collection_rate returned before P0-2 for a late payment of
		// last month's rent beside this month's: every receipt dated in the
		// month, over the month's rent.
		expect(() =>
			mapCollectionRateRow(
				row({ scheduled: 2000, collected: 4000, rate: 200 }),
			),
		).toThrow(/collected 4000 of 2000 due/);
	});

	it.each([
		["collected above due", { collected: 1000.01, rate: 100 }, /collected/],
		["negative collected", { collected: -1, rate: 0 }, /collected/],
		["negative due", { scheduled: -10, collected: -10, rate: 0 }, /collected/],
		["a rate above 100", { collected: 1000, rate: 100.1 }, /rate 100.1/],
		["a negative rate", { collected: 0, rate: -0.1 }, /rate -0.1/],
		[
			"a rate with nothing due",
			{ scheduled: 0, collected: 0, rate: 5 },
			/not 0 with nothing due/,
		],
	])("throws on %s", (_case, patch, message) => {
		expect(() => mapCollectionRateRow(row(patch))).toThrow(message);
	});
});

describe("ownerDashboardKeys.financial.collectionRate", () => {
	it("nests under the financial branch so ledger mutations flush it", () => {
		expect(ownerDashboardKeys.financial.collectionRate("2026-12-01")).toEqual([
			"owner-dashboard",
			"financial",
			"collection-rate",
			"2026-12-01",
		]);
	});

	it("keys on the owner's day so a rollover cannot serve a stale rate", () => {
		// get_collection_rate derives the owner's month from p_today, which is
		// this key's last element: the key changes on the day the figure can.
		expect(
			ownerDashboardKeys.financial.collectionRate("2026-11-30"),
		).not.toEqual(ownerDashboardKeys.financial.collectionRate("2026-12-01"));
	});
});
