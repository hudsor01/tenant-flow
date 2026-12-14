/**
 * Vendor Row Mapper: the typed PostgREST boundary for `vendors` rows (CLAUDE.md
 * "RPC / PostgREST return typing"; mirrors `mapMaintenanceRow`).
 *
 * NOT-NULL columns throw when absent, so a dropped `.select(...)` column
 * surfaces at the boundary. `trade` and `status` are validated against the
 * table's CHECK constraints (vendors_trade_check, vendors_status_check), so a
 * value outside them fails loudly instead of reaching a label lookup.
 */

import { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import { nullableNumber, nullableString, requireString } from "#lib/row-shape";
import type { Vendor, VendorStatus, VendorTrade } from "#types/domain";

const vendorTradeSchema: z.ZodType<VendorTrade> = z.enum([
	"plumbing",
	"electrical",
	"hvac",
	"carpentry",
	"painting",
	"landscaping",
	"appliance",
	"general",
	"other",
]);

const vendorStatusSchema: z.ZodType<VendorStatus> = z.enum([
	"active",
	"inactive",
]);

function requireEnum<T>(
	schema: z.ZodType<T>,
	value: unknown,
	field: string,
): T {
	const parsed = schema.safeParse(value);
	if (!parsed.success) {
		throw new DiagnosticError(
			`mapVendorRow: invalid ${field} '${String(value)}' from PostgREST response`,
		);
	}
	return parsed.data;
}

/** Map a `vendors` PostgREST row to the strictly-typed `Vendor`. */
export function mapVendorRow(raw: unknown): Vendor {
	const mapper = "mapVendorRow";
	const row =
		typeof raw === "object" && raw !== null && !Array.isArray(raw)
			? (raw as Record<string, unknown>)
			: {};
	return {
		id: requireString(mapper, row, "id"),
		owner_user_id: requireString(mapper, row, "owner_user_id"),
		name: requireString(mapper, row, "name"),
		email: nullableString(mapper, row, "email"),
		phone: nullableString(mapper, row, "phone"),
		trade: requireEnum(vendorTradeSchema, row.trade, "trade"),
		hourly_rate: nullableNumber(mapper, row, "hourly_rate"),
		status: requireEnum(vendorStatusSchema, row.status, "status"),
		notes: nullableString(mapper, row, "notes"),
		created_at: requireString(mapper, row, "created_at"),
		updated_at: requireString(mapper, row, "updated_at"),
	};
}
