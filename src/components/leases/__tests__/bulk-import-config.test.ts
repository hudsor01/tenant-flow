import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCsvTemplate } from "#components/bulk-import/parse-csv-with-schema";

const { rpcMock } = vi.hoisted(() => ({
	rpcMock: vi.fn(async () => ({ error: null })),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: rpcMock }),
}));

import { leaseBulkImportConfig } from "#components/leases/bulk-import-config";
import {
	type LeaseImportLookup,
	resolveLeaseRows,
} from "#components/leases/resolve-lease-import";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { rentRollKeys } from "#hooks/api/query-keys/rent-roll-keys";
import { reportKeys } from "#hooks/api/query-keys/report-keys";
import { analyticsQueries } from "#hooks/api/use-analytics";

/**
 * Lease rows name the property, unit and tenant (owner 2026-11-26: the old
 * unit_id / primary_tenant_id columns asked for ids the app never shows).
 * A row: property, unit, tenant_email, start_date, end_date, rent_amount,
 * security_deposit, payment_day, rent_currency, status, grace_period_days
 * (the last two since P1-9, 2026-12-21; both optional).
 */
const row = (overrides: Partial<Record<string, string>> = {}): string[] => {
	const base: Record<string, string> = {
		property: "Maple Street Duplex",
		unit: "A",
		tenant_email: "jordan@example.com",
		start_date: "2026-05-01",
		end_date: "2027-04-30",
		rent_amount: "1800",
		security_deposit: "1800",
		payment_day: "1",
		rent_currency: "USD",
		status: "",
		grace_period_days: "",
		...overrides,
	};
	return [
		base.property,
		base.unit,
		base.tenant_email,
		base.start_date,
		base.end_date,
		base.rent_amount,
		base.security_deposit,
		base.payment_day,
		base.rent_currency,
		base.status,
		base.grace_period_days,
	].map((value) => value ?? "");
};

describe("leaseBulkImportConfig", () => {
	const config = leaseBulkImportConfig();
	const parse = (...rows: string[][]) =>
		config.parseAndValidate(buildCsvTemplate(config.templateHeaders, rows));
	const fieldsOf = (result: ReturnType<typeof parse>, i = 0) =>
		(result.rows[i]?.errors ?? []).map((e) => e.field);

	it("asks for names a landlord knows, not internal ids", () => {
		expect(config.templateHeaders.slice(0, 3)).toEqual([
			"property",
			"unit",
			"tenant_email",
		]);
		expect(config.templateHeaders).not.toContain("unit_id");
		expect(config.templateHeaders).not.toContain("primary_tenant_id");
	});

	it("sample rows pass validation", () => {
		const result = config.parseAndValidate(
			buildCsvTemplate(config.templateHeaders, config.templateSampleRows),
		);
		for (const parsed of result.rows) expect(parsed.errors).toEqual([]);
	});

	it("sample rows must align with header length", () => {
		for (const sample of config.templateSampleRows) {
			expect(sample).toHaveLength(config.templateHeaders.length);
		}
	});

	it("rejects a blank property name and an invalid tenant email", () => {
		const fields = fieldsOf(parse(row({ property: "", tenant_email: "nope" })));
		expect(fields).toContain("property");
		expect(fields).toContain("tenant_email");
	});

	it("rejects a date that is not YYYY-MM-DD, or not a real day", () => {
		expect(fieldsOf(parse(row({ start_date: "05/01/2026" })))).toContain(
			"start_date",
		);
		expect(fieldsOf(parse(row({ end_date: "2027-02-30" })))).toContain(
			"end_date",
		);
	});

	// QA 2026-11-29 F36: a blank end date is a month-to-month lease, which
	// bulk_import_create_lease takes as a null end date.
	it("imports a blank end date as a month-to-month lease", async () => {
		const result = parse(row({ end_date: "" }));
		expect(result.rows[0]?.errors).toEqual([]);
		const parsed = result.rows[0]?.parsed;
		expect(parsed?.end_date).toBeNull();
		if (!parsed) return;

		rpcMock.mockClear();
		await config.insertRow({
			...parsed,
			unit_id: "u-a",
			primary_tenant_id: "t-jordan",
		});
		expect(rpcMock).toHaveBeenCalledWith(
			"bulk_import_create_lease",
			expect.objectContaining({ p_end_date: null }),
		);
	});

	it("rejects an end date on or before the start date", () => {
		expect(
			fieldsOf(
				parse(row({ start_date: "2026-05-01", end_date: "2026-05-01" })),
			),
		).toContain("end_date");
	});

	it("rejects blank rent_amount", () => {
		expect(fieldsOf(parse(row({ rent_amount: "" })))).toContain("rent_amount");
	});

	it("rejects a fractional (cents) rent_amount instead of silently rounding (FORM-06)", () => {
		expect(fieldsOf(parse(row({ rent_amount: "1800.50" })))).toContain(
			"rent_amount",
		);
	});

	it("rejects blank security_deposit (no silent $0 coercion)", () => {
		expect(fieldsOf(parse(row({ security_deposit: "" })))).toContain(
			"security_deposit",
		);
	});

	it("rejects explicit payment_day=0 with a schema error", () => {
		expect(fieldsOf(parse(row({ payment_day: "0" })))).toContain("payment_day");
	});

	it("imports a non-USD currency code as-is", () => {
		const result = parse(row({ rent_currency: "EUR" }));
		expect(result.rows[0]?.errors).toEqual([]);
		expect(result.rows[0]?.parsed?.rent_currency).toBe("EUR");
	});

	it("rejects a malformed 2-letter currency code", () => {
		expect(fieldsOf(parse(row({ rent_currency: "US" })))).toContain(
			"rent_currency",
		);
	});

	it("defaults a blank currency cell to USD", () => {
		const result = parse(row({ rent_currency: "" }));
		expect(result.rows[0]?.errors).toEqual([]);
		expect(result.rows[0]?.parsed?.rent_currency).toBe("USD");
	});
});

// P1-9 (owner's pre-campaign fix list, 2026-12-21): imported leases landed
// as drafts with a grace period of "None".
describe("lease import: status and grace_period_days", () => {
	const config = leaseBulkImportConfig();
	const parse = (...rows: string[][]) =>
		config.parseAndValidate(buildCsvTemplate(config.templateHeaders, rows));
	const errorsOf = (result: ReturnType<typeof parse>) =>
		result.rows[0]?.errors ?? [];
	/** The arguments one parsed row sends to bulk_import_create_lease. */
	const sent = async (overrides: Partial<Record<string, string>>) => {
		const result = parse(row(overrides));
		expect(errorsOf(result)).toEqual([]);
		const parsed = result.rows[0]?.parsed;
		if (!parsed) throw new Error("the row did not parse");
		rpcMock.mockClear();
		await config.insertRow({
			...parsed,
			unit_id: "u-a",
			primary_tenant_id: "t-jordan",
		});
		expect(rpcMock).toHaveBeenCalledTimes(1);
		const call: unknown[] = rpcMock.mock.calls[0] ?? [];
		expect(call[0]).toBe("bulk_import_create_lease");
		return call[1];
	};

	afterEach(() => {
		vi.useRealTimers();
	});

	it("offers both columns in the template, after the ones it had", () => {
		expect(config.templateHeaders.slice(-2)).toEqual([
			"status",
			"grace_period_days",
		]);
	});

	it("reads a file without the two columns as drafts with 3 days", async () => {
		const result = config.parseAndValidate(
			buildCsvTemplate(config.templateHeaders.slice(0, 9), [row().slice(0, 9)]),
		);
		expect(result.rows[0]?.errors).toEqual([]);
		expect(result.rows[0]?.parsed).toMatchObject({
			status: "draft",
			grace_period_days: 3,
		});
	});

	it("sends a blank status as draft", async () => {
		expect(await sent({ status: "" })).toMatchObject({
			p_lease_status: "draft",
		});
	});

	it("sends active as active, whatever its capitals or spaces", async () => {
		expect(await sent({ status: "active", end_date: "" })).toMatchObject({
			p_lease_status: "active",
		});
		expect(await sent({ status: " Active ", end_date: "" })).toMatchObject({
			p_lease_status: "active",
		});
		expect(await sent({ status: "DRAFT" })).toMatchObject({
			p_lease_status: "draft",
		});
	});

	it("refuses pending_signature with its own row error", () => {
		const result = parse(row({ status: "Pending_Signature" }));
		expect(result.rows[0]?.parsed).toBeNull();
		expect(errorsOf(result)).toEqual([
			{
				field: "status",
				message:
					"Status can't be pending_signature: import the lease as draft, then send it for signature from its page",
			},
		]);
	});

	it.each(["signed", "ended", "terminated", "expired", "inactive"])(
		"refuses the status %s",
		(status) => {
			const result = parse(row({ status }));
			expect(result.rows[0]?.parsed).toBeNull();
			expect(errorsOf(result)).toEqual([
				{
					field: "status",
					message: "Status must be draft or active (blank means draft)",
				},
			]);
		},
	);

	it("refuses an active lease whose end date is before today", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 21, 12));
		const result = parse(
			row({
				status: "active",
				start_date: "2025-01-01",
				end_date: "2026-12-20",
			}),
		);
		expect(result.rows[0]?.parsed).toBeNull();
		expect(errorsOf(result)).toEqual([
			{
				field: "status",
				message:
					"An active lease can't have an end_date before today: correct end_date or status",
			},
		]);
	});

	it("takes an active lease that ends today, or has no end date", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 21, 12));
		const endsToday = parse(
			row({
				status: "active",
				start_date: "2025-01-01",
				end_date: "2026-12-21",
			}),
		);
		expect(errorsOf(endsToday)).toEqual([]);
		const monthToMonth = parse(
			row({ status: "active", start_date: "2025-01-01", end_date: "" }),
		);
		expect(errorsOf(monthToMonth)).toEqual([]);
	});

	it("takes a draft whose end date is before today", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 21, 12));
		const result = parse(
			row({ status: "", start_date: "2025-01-01", end_date: "2026-12-20" }),
		);
		expect(errorsOf(result)).toEqual([]);
	});

	it("sends a blank grace period as 3 days, the lease wizard's start", async () => {
		expect(await sent({ grace_period_days: "" })).toMatchObject({
			p_grace_period_days: 3,
		});
	});

	it("sends 0 as 0, never as blank", async () => {
		expect(await sent({ grace_period_days: "0" })).toMatchObject({
			p_grace_period_days: 0,
		});
	});

	it("sends the bounds 30 and a middle value as written", async () => {
		expect(await sent({ grace_period_days: "30" })).toMatchObject({
			p_grace_period_days: 30,
		});
		expect(await sent({ grace_period_days: " 5 " })).toMatchObject({
			p_grace_period_days: 5,
		});
	});

	it.each(["31", "-1", "2.5", "three"])(
		"refuses the grace period %s",
		(grace_period_days) => {
			const result = parse(row({ grace_period_days }));
			expect(result.rows[0]?.parsed).toBeNull();
			expect(errorsOf(result)).toEqual([
				{
					field: "grace_period_days",
					message: "Grace period must be a whole number of days from 0 to 30",
				},
			]);
		},
	);
});

// The wizard seeds its terms step with a literal; the import's blank-cell
// value is meant to be the same number.
describe("the import's blank grace period is the lease wizard's", () => {
	it("both start at 3 days", async () => {
		const { readFileSync } = await import("node:fs");
		const wizard = readFileSync(
			"src/components/leases/wizard/lease-creation-wizard.tsx",
			"utf8",
		);
		const importer = readFileSync(
			"src/components/leases/bulk-import-config.ts",
			"utf8",
		);
		expect(wizard).toContain("grace_period_days: 3,");
		expect(importer).toContain("const IMPORT_GRACE_PERIOD_DAYS = 3;");
	});
});

describe("resolveLeaseRows", () => {
	const config = leaseBulkImportConfig();
	const lookup: LeaseImportLookup = {
		properties: [
			{ id: "p-duplex", name: "Maple Street Duplex" },
			{ id: "p-house", name: "Oak Avenue House" },
			{ id: "p-twin-1", name: "Twin Pines" },
			{ id: "p-twin-2", name: "twin pines " },
			{ id: "p-empty", name: "Empty Lot" },
		],
		units: [
			{ id: "u-a", unit_number: "A", property_id: "p-duplex" },
			{ id: "u-b", unit_number: "B", property_id: "p-duplex" },
			{ id: "u-house", unit_number: "1", property_id: "p-house" },
		],
		tenants: [
			{ id: "t-jordan", email: "Jordan@Example.com" },
			{ id: "t-sam", email: "sam@example.com" },
			{ id: "t-dup-1", email: "dup@example.com" },
			{ id: "t-dup-2", email: "dup@example.com" },
		],
	};
	const resolve = (...rows: string[][]) =>
		resolveLeaseRows(
			config.parseAndValidate(buildCsvTemplate(config.templateHeaders, rows)),
			lookup,
		);
	const errorsOf = (result: ReturnType<typeof resolve>, i = 0) =>
		result.rows[i]?.errors ?? [];

	it("matches the property, unit and tenant to ids, ignoring case and spaces", () => {
		const result = resolve(
			row({
				property: " maple street duplex ",
				unit: "b",
				tenant_email: "JORDAN@example.com",
			}),
		);
		expect(errorsOf(result)).toEqual([]);
		expect(result.rows[0]?.parsed?.unit_id).toBe("u-b");
		expect(result.rows[0]?.parsed?.primary_tenant_id).toBe("t-jordan");
	});

	it("takes a property's only unit when the unit cell is blank", () => {
		const result = resolve(
			row({
				property: "Oak Avenue House",
				unit: "",
				tenant_email: "sam@example.com",
			}),
		);
		expect(errorsOf(result)).toEqual([]);
		expect(result.rows[0]?.parsed?.unit_id).toBe("u-house");
	});

	it("asks for the unit when the property has several", () => {
		const result = resolve(row({ unit: "" }));
		expect(result.rows[0]?.parsed).toBeNull();
		expect(errorsOf(result)).toEqual([
			{
				field: "unit",
				message: '"Maple Street Duplex" has 2 units: name the unit',
			},
		]);
	});

	it("names a property with no units yet", () => {
		const result = resolve(row({ property: "Empty Lot", unit: "" }));
		expect(errorsOf(result)[0]?.message).toBe(
			'"Empty Lot" has no units yet: add one on its page first',
		);
	});

	it("names what did not match", () => {
		const result = resolve(
			row({ property: "Elm Court" }),
			row({ unit: "C" }),
			row({ tenant_email: "nobody@example.com" }),
		);
		expect(errorsOf(result, 0)).toEqual([
			{ field: "property", message: 'No property named "Elm Court"' },
		]);
		expect(errorsOf(result, 1)).toEqual([
			{ field: "unit", message: '"Maple Street Duplex" has no unit "C"' },
		]);
		expect(errorsOf(result, 2)).toEqual([
			{
				field: "tenant_email",
				message:
					"No tenant with the email nobody@example.com: add the tenant first",
			},
		]);
		for (const r of result.rows) expect(r.parsed).toBeNull();
	});

	it("refuses an ambiguous property name or tenant email", () => {
		const result = resolve(
			row({ property: "Twin Pines", unit: "" }),
			row({ tenant_email: "dup@example.com" }),
		);
		expect(errorsOf(result, 0)[0]?.message).toBe(
			'2 properties are named "Twin Pines": rename one so each name is unique',
		);
		expect(errorsOf(result, 1)[0]?.message).toBe(
			"2 tenants have the email dup@example.com",
		);
	});

	it("leaves a row that failed parsing as it was", () => {
		const result = resolve(row({ rent_amount: "" }));
		expect(result.rows[0]?.parsed).toBeNull();
		expect(errorsOf(result).map((e) => e.field)).toContain("rent_amount");
	});
});

it("refreshes every page a new lease changes", () => {
	// An import can add active leases, which fill units and add rent.
	expect(leaseBulkImportConfig().invalidateKeys).toEqual(
		expect.arrayContaining([
			["leases"],
			["tenants"],
			["units"],
			ownerDashboardKeys.all,
			rentRollKeys.all,
			analyticsQueries.all(),
			reportKeys.all,
		]),
	);
});
