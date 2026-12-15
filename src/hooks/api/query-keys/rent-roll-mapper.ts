/**
 * Boundary mapper for `get_rent_roll` (ROLL-01, ROLL-04), split from
 * `rent-roll-keys.ts` (which owns the types and the query leaf) for the
 * 300-line file size rule.
 *
 * MONEY BOUNDARY (D-02): every figure is the rent ledger's `numeric(10,2)`
 * DOLLARS (lease rent is whole dollars), arriving as a JSON number or a numeric
 * string. The mapper coerces with `Number()` and nothing else: no scaling.
 *
 * NULL IS NOT ZERO (D-04, ROLL-04): an untracked lease has no ledger, so its
 * five figures are JSON null, as is every subtotal or total with no tracked
 * lease under it; a Vacant row carries no lease and no figure. The mapper keeps
 * null distinct from 0 (never a zero fallback) and rejects a roll that breaks
 * the rule, so a server-side regression to "$0 owed" fails loudly here
 * instead of rendering a dishonest $0. The checks mirror the SQL exactly:
 * aggregates are `sum(...) filter (where tracked)`, row figures are
 * `case when tracked then ... end`, tracked rows coalesce their sums to 0.
 *
 * Analog: `expiring-leases-mapper.ts` (zod safeParse, DiagnosticError naming
 * the first issue's path).
 */

import { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import { jsonObject } from "#lib/rpc-shape";
import type { RentRoll, RentRollFigures } from "./rent-roll-keys";

/** A dollar figure: a finite JSON number or numeric string, or null. Never scaled. */
const dollarsSchema = z
	.union([z.number(), z.string()])
	.nullable()
	.transform((value, ctx) => {
		if (value === null) return null;
		const amount =
			typeof value === "string" && value.trim() === ""
				? Number.NaN
				: Number(value);
		if (!Number.isFinite(amount)) {
			ctx.addIssue({ code: "custom", message: "not a finite dollar amount" });
			return z.NEVER;
		}
		return amount;
	});

const countSchema = z.number().int().nonnegative();

const FIGURE_FIELDS = [
	"charged",
	"received",
	"month_balance",
	"earlier_balance",
	"total_owed",
] as const;

const figuresShape = {
	charged: dollarsSchema,
	received: dollarsSchema,
	month_balance: dollarsSchema,
	earlier_balance: dollarsSchema,
	total_owed: dollarsSchema,
};

type RawFigures = Record<(typeof FIGURE_FIELDS)[number], number | null>;

/**
 * Hold an aggregate's figures to SQL's `sum(...) filter (where tracked)`: all
 * null with no tracked lease under it, all present with at least one.
 */
function checkAggregate(
	value: RawFigures & { tracked_leases: number },
	ctx: z.RefinementCtx,
): void {
	const tracked = value.tracked_leases > 0;
	for (const field of FIGURE_FIELDS) {
		if ((value[field] === null) === tracked) {
			ctx.addIssue({
				code: "custom",
				path: [field],
				message: tracked
					? "missing with tracked leases"
					: "must be null with no tracked lease (ROLL-04)",
			});
		}
	}
}

const rowSchema = z
	.object({
		kind: z.enum(["lease", "vacant"]),
		unit_id: z.string(),
		unit_number: z.string().nullable(),
		lease_id: z.string().nullable(),
		lease_status: z.string().nullable(),
		tenant_name: z.string().nullable(),
		rent_amount: dollarsSchema,
		tracked: z.boolean().nullable(),
		...figuresShape,
		has_month_charge: z.boolean().nullable(),
		days_late: z.number().int().nullable(),
	})
	.superRefine((row, ctx) => {
		const mustBeNull = (field: keyof typeof row, why: string) => {
			if (row[field] !== null) {
				ctx.addIssue({ code: "custom", path: [field], message: why });
			}
		};
		if (row.kind === "vacant") {
			for (const field of [
				"lease_id",
				"lease_status",
				"tenant_name",
				"rent_amount",
				"tracked",
				...FIGURE_FIELDS,
				"has_month_charge",
				"days_late",
			] as const) {
				mustBeNull(field, "a Vacant row carries no lease");
			}
			return;
		}
		if (row.lease_id === null) {
			ctx.addIssue({
				code: "custom",
				path: ["lease_id"],
				message: "a lease row needs its lease",
			});
		}
		if (row.tracked === null) {
			ctx.addIssue({
				code: "custom",
				path: ["tracked"],
				message: "a lease row is tracked or not",
			});
			return;
		}
		if (!row.tracked) {
			for (const field of [
				...FIGURE_FIELDS,
				"has_month_charge",
				"days_late",
			] as const) {
				mustBeNull(field, "an untracked lease has no ledger figure (ROLL-04)");
			}
			return;
		}
		for (const field of [...FIGURE_FIELDS, "has_month_charge"] as const) {
			if (row[field] === null) {
				ctx.addIssue({
					code: "custom",
					path: [field],
					message: "missing on a tracked lease",
				});
			}
		}
	});

const subtotalSchema = z
	.object({
		...figuresShape,
		tracked_leases: countSchema,
		untracked_leases: countSchema,
	})
	.superRefine(checkAggregate);

const totalsSchema = z
	.object({
		...figuresShape,
		late_leases: countSchema,
		tracked_leases: countSchema,
		untracked_leases: countSchema,
		vacant_units: countSchema,
		units: countSchema,
		properties: countSchema,
	})
	.superRefine(checkAggregate);

const rentRollSchema = z.object({
	month: z.string(),
	today: z.string(),
	earliest_month: z.string().nullable(),
	totals: totalsSchema,
	properties: z.array(
		z.object({
			property_id: z.string(),
			property_name: z.string(),
			address_line1: z.string().nullable(),
			unit_count: countSchema,
			subtotal: subtotalSchema,
			rows: z.array(rowSchema),
		}),
	),
});

function toFigures(raw: RawFigures): RentRollFigures {
	return {
		charged: raw.charged,
		received: raw.received,
		monthBalance: raw.month_balance,
		earlierBalance: raw.earlier_balance,
		totalOwed: raw.total_owed,
	};
}

/** Validate and map a `get_rent_roll` result; a contract break throws a DiagnosticError. */
export function mapRentRoll(data: unknown): RentRoll {
	const parsed = rentRollSchema.safeParse(jsonObject<object>(data));
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		const path = issue?.path.join(".") || "<root>";
		throw new DiagnosticError(
			`mapRentRoll: invalid rent roll at '${path}': ${issue?.message ?? "validation failed"}`,
		);
	}
	const { month, today, earliest_month, totals, properties } = parsed.data;
	return {
		month,
		today,
		earliestMonth: earliest_month,
		totals: {
			...toFigures(totals),
			lateLeases: totals.late_leases,
			trackedLeases: totals.tracked_leases,
			untrackedLeases: totals.untracked_leases,
			vacantUnits: totals.vacant_units,
			units: totals.units,
			properties: totals.properties,
		},
		properties: properties.map((property) => ({
			propertyId: property.property_id,
			propertyName: property.property_name,
			addressLine1: property.address_line1,
			unitCount: property.unit_count,
			subtotal: {
				...toFigures(property.subtotal),
				trackedLeases: property.subtotal.tracked_leases,
				untrackedLeases: property.subtotal.untracked_leases,
			},
			rows: property.rows.map((row) => ({
				kind: row.kind,
				unitId: row.unit_id,
				unitNumber: row.unit_number,
				leaseId: row.lease_id,
				leaseStatus: row.lease_status,
				tenantName: row.tenant_name,
				rentAmount: row.rent_amount,
				tracked: row.tracked,
				...toFigures(row),
				hasMonthCharge: row.has_month_charge,
				daysLate: row.days_late,
			})),
		})),
	};
}
