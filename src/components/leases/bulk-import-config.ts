/**
 * Lease bulk-import configuration (v2.3 Phase 58; names, not ids, since
 * 2026-11-26).
 *
 * A row names its lease the way a landlord knows it: the property's name,
 * the unit's number and the tenant's email. The app shows no internal ids,
 * so the old unit_id / primary_tenant_id columns could not be filled in.
 * `resolveRows` loads the owner's properties, units and tenants once and
 * matches each row to ids before the preview, so a name that matches
 * nothing (or more than one record) is a row error there, and nothing
 * imports until every row matches.
 *
 * Each row then goes through the `bulk_import_create_lease` SECURITY
 * DEFINER RPC, which inserts the lease and its lease_tenants row
 * atomically and enforces ownership, the overlap check and input ranges.
 *
 * P1-9 (2026-12-21): two optional columns. `status` says whether the lease
 * is a draft (blank) or already running (active); `grace_period_days` is the
 * lease's grace period, 3 when blank, as the lease wizard starts.
 */

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { parseCsvWithSchema } from "#components/bulk-import/parse-csv-with-schema";
import type { BulkImportConfig } from "#components/bulk-import/types";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { formatCount } from "#lib/formatters/count";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import { emailSchema } from "#lib/validation/common";
import { leaseInputSchema } from "#lib/validation/leases";
import type { Database } from "#types/supabase";
import {
	type LeaseImportLookup,
	resolveLeaseRows,
} from "./resolve-lease-import";

const TEMPLATE_HEADERS = [
	"property",
	"unit",
	"tenant_email",
	"start_date",
	"end_date",
	"rent_amount",
	"security_deposit",
	"payment_day",
	"rent_currency",
	"status",
	"grace_period_days",
] as const;

const TEMPLATE_SAMPLE_ROWS = [
	[
		"Maple Street Duplex",
		"A",
		"jordan@example.com",
		"2026-05-01",
		"2027-04-30",
		"1800",
		"1800",
		"1",
		"USD",
		"draft",
		"3",
	],
	// Active with no end date: a sample that stays valid whatever today is
	// (an active lease whose end date has passed is a row error).
	[
		"Oak Avenue House",
		"",
		"sam@example.com",
		"2026-06-01",
		"",
		"2400",
		"2400",
		"5",
		"USD",
		"active",
		"5",
	],
] as const;

const IMPORT_LEASE_STATUSES = ["draft", "active"] as const;
type ImportLeaseStatus = (typeof IMPORT_LEASE_STATUSES)[number];
const isImportLeaseStatus = (value: string): value is ImportLeaseStatus =>
	IMPORT_LEASE_STATUSES.some((status) => status === value);

/**
 * The grace period a row gets when its `grace_period_days` cell is blank: the
 * value the lease wizard starts at (`lease-creation-wizard.tsx`), so an
 * imported lease and one made by hand agree. The column's own default is 0,
 * which the lease page shows as "None".
 */
const IMPORT_GRACE_PERIOD_DAYS = 3;

const GRACE_PERIOD_ERROR =
	"Grace period must be a whole number of days from 0 to 30";

const ymdDate = (label: string) =>
	z
		.string()
		.min(1, `${label} is required`)
		.refine((value) => parseLocalYmd(value) !== undefined, {
			error: `${label} must be a real date written YYYY-MM-DD`,
		});

// The shared lease schema, with the names a landlord knows in place of the
// two ids, which `resolveRows` fills in. security_deposit stays required
// (no silent $0 for a blank cell), as do rent_amount and payment_day; the
// shared fields keep their whole-dollar and range guards.
const leaseImportSchema = leaseInputSchema
	.omit({ lease_status: true, unit_id: true, primary_tenant_id: true })
	.extend({
		property: z.string().trim().min(1, "Property name is required"),
		unit: z.string().trim(),
		tenant_email: emailSchema,
		start_date: ymdDate("Start date"),
		// QA 2026-11-29 F36: a blank end date is a month-to-month lease (null),
		// as bulk_import_create_lease takes it.
		end_date: z
			.string()
			.refine((value) => value === "" || parseLocalYmd(value) !== undefined, {
				error: "End date must be a real date written YYYY-MM-DD",
			})
			.transform((value) => (value === "" ? null : value)),
		// Blank is a draft. Only draft and active: pending_signature would
		// lock the lease's terms with no signing request behind it, and the
		// other statuses are ends a lease reaches, not ones it starts in.
		// mapRow trims and lower-cases the cell.
		status: z
			.string()
			.refine((value) => value !== "pending_signature", {
				error:
					"Status can't be pending_signature: import the lease as draft, then send it for signature from its page",
			})
			.refine(
				(value) =>
					value === "pending_signature" ||
					value === "" ||
					isImportLeaseStatus(value),
				{ error: "Status must be draft or active (blank means draft)" },
			)
			.transform(
				(value): ImportLeaseStatus =>
					isImportLeaseStatus(value) ? value : "draft",
			),
		// Blank is the lease wizard's starting value, not the column's 0
		// (which the lease page shows as "None").
		grace_period_days: z
			.number({ error: GRACE_PERIOD_ERROR })
			.int(GRACE_PERIOD_ERROR)
			.min(0, GRACE_PERIOD_ERROR)
			.max(30, GRACE_PERIOD_ERROR)
			.default(IMPORT_GRACE_PERIOD_DAYS),
		unit_id: z.string().optional(),
		primary_tenant_id: z.string().optional(),
	})
	.refine(
		(row) => {
			if (row.end_date === null) return true;
			const start = parseLocalYmd(row.start_date);
			const end = parseLocalYmd(row.end_date);
			return !start || !end || end > start;
		},
		{ error: "End date must be after the start date", path: ["end_date"] },
	)
	.refine(
		(row) => {
			// The nightly expire_leases() would expire it the same night and
			// tell the owner a lease they just imported has expired.
			if (row.status !== "active" || row.end_date === null) return true;
			// Both are YYYY-MM-DD (the field's own check), which sort as dates.
			return row.end_date >= formatLocalYmd(new Date());
		},
		{
			error:
				"An active lease can't have an end_date before today: correct end_date or status",
			path: ["status"],
		},
	);

export type LeaseImportRow = z.infer<typeof leaseImportSchema>;

const PAGE_SIZE = 1000;

/** Every row of a select, a page at a time: PostgREST caps one at 1000. */
async function allRows<T>(
	page: (
		from: number,
		to: number,
	) => PromiseLike<{
		data: T[] | null;
		error: PostgrestError | null;
	}>,
): Promise<T[]> {
	const collected: T[] = [];
	for (let from = 0; ; from += PAGE_SIZE) {
		const { data, error } = await page(from, from + PAGE_SIZE - 1);
		if (error) handlePostgrestError(error, "lease import");
		collected.push(...(data ?? []));
		if ((data ?? []).length < PAGE_SIZE) return collected;
	}
}

/** The owner's properties, units and tenants (RLS scopes each read). */
async function loadLeaseLookup(): Promise<LeaseImportLookup> {
	const supabase = createClient();
	const [properties, units, tenants] = await Promise.all([
		allRows((from, to) =>
			supabase
				.from("properties")
				.select("id, name")
				.neq("status", "inactive")
				.order("id")
				.range(from, to),
		),
		allRows((from, to) =>
			supabase
				.from("units")
				.select("id, unit_number, property_id")
				.neq("status", "inactive")
				.order("id")
				.range(from, to),
		),
		allRows((from, to) =>
			supabase
				.from("tenants")
				.select("id, email")
				.neq("status", "inactive")
				.order("id")
				.range(from, to),
		),
	]);
	return { properties, units, tenants };
}

function coerceOptionalNumber(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const trimmed = value.trim();
	if (trimmed === "") return undefined;
	const parsed = Number(trimmed);
	return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * A grace period cell: blank is left out (the schema's default applies);
 * anything else is its number, NaN for text, which the schema refuses. Not
 * `coerceOptionalNumber`, which reads text as blank: "three" must be a row
 * error, never a silent 3.
 */
function coerceGracePeriod(value: string | undefined): number | undefined {
	const trimmed = (value ?? "").trim();
	return trimmed === "" ? undefined : Number(trimmed);
}

/**
 * bulk_import_create_lease's arguments. `p_grace_period_days` is newer than
 * the generated `src/types/supabase.ts` (migration
 * 20261221182208_lease_import_status_and_grace.sql); once `bun run db:types`
 * has run against the migrated database the generated Args name it and this
 * intersection can go.
 */
type BulkImportCreateLeaseArgs =
	Database["public"]["Functions"]["bulk_import_create_lease"]["Args"] & {
		p_grace_period_days: number;
	};

function coerceOptionalCurrency(value: string | undefined): string | undefined {
	if (!value) return undefined;
	const trimmed = value.trim().toUpperCase();
	// A blank cell falls back to the schema's `.default('USD')`.
	return trimmed === "" ? undefined : trimmed;
}

export function leaseBulkImportConfig(): BulkImportConfig<LeaseImportRow> {
	return {
		entityLabel: { singular: "Lease", plural: "Leases" },
		templateFilename: "lease-import-template.csv",
		templateHeaders: TEMPLATE_HEADERS,
		templateSampleRows: TEMPLATE_SAMPLE_ROWS,
		requiredFields:
			"property (its name), tenant_email, start_date (YYYY-MM-DD), rent_amount, security_deposit, payment_day",
		optionalFields: `unit (its number; leave blank when the property has one unit), end_date (YYYY-MM-DD; leave blank for a month-to-month lease), rent_currency (3-letter code, defaults to USD), status (draft or active; leave blank for a draft), grace_period_days (0 to 30; leave blank for ${formatCount(IMPORT_GRACE_PERIOD_DAYS, "day")})`,
		parseAndValidate: (csvText) =>
			parseCsvWithSchema(csvText, {
				schema: leaseImportSchema,
				mapRow: (raw) => {
					const rent_amount = coerceOptionalNumber(raw.rent_amount);
					const payment_day = coerceOptionalNumber(raw.payment_day);
					const security_deposit = coerceOptionalNumber(raw.security_deposit);
					const rent_currency = coerceOptionalCurrency(raw.rent_currency);
					const grace_period_days = coerceGracePeriod(raw.grace_period_days);
					return {
						property: raw.property ?? "",
						unit: raw.unit ?? "",
						tenant_email: (raw.tenant_email ?? "").trim(),
						start_date: (raw.start_date ?? "").trim(),
						end_date: (raw.end_date ?? "").trim(),
						status: (raw.status ?? "").trim().toLowerCase(),
						...(grace_period_days !== undefined ? { grace_period_days } : {}),
						...(rent_amount !== undefined ? { rent_amount } : {}),
						...(security_deposit !== undefined ? { security_deposit } : {}),
						...(payment_day !== undefined ? { payment_day } : {}),
						...(rent_currency !== undefined ? { rent_currency } : {}),
					};
				},
			}),
		resolveRows: async (result) =>
			resolveLeaseRows(result, await loadLeaseLookup()),
		insertRow: async (row) => {
			// resolveRows gives every importable row both ids; a row without
			// them never reaches here, but fail it rather than send nulls.
			if (!row.unit_id || !row.primary_tenant_id) {
				return {
					error: new Error("The row was not matched to a unit and tenant"),
				};
			}
			const supabase = createClient();
			const args: BulkImportCreateLeaseArgs = {
				p_unit_id: row.unit_id,
				p_primary_tenant_id: row.primary_tenant_id,
				p_start_date: row.start_date,
				// A null end date is month-to-month (QA 2026-11-29 F36), which the
				// RPC takes; the generator types every function argument as
				// non-null, so the argument is narrowed to its declared type here.
				p_end_date: row.end_date as string,
				p_rent_amount: row.rent_amount,
				p_security_deposit: row.security_deposit,
				p_payment_day: row.payment_day,
				...(row.rent_currency ? { p_rent_currency: row.rent_currency } : {}),
				p_lease_status: row.status,
				p_grace_period_days: row.grace_period_days,
			};
			const { error } = await supabase.rpc("bulk_import_create_lease", args);
			return { error };
		},
		invalidateKeys: [
			leaseQueries.all(),
			tenantQueries.all(),
			ownerDashboardKeys.all,
		],
	};
}
