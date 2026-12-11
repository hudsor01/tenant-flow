/**
 * Property Row Mappers: the typed PostgREST boundary for `properties` rows
 * (CLAUDE.md "RPC / PostgREST return typing"; mirrors `mapDocumentRow` and
 * `mapExpenseRow`).
 *
 * NOT NULL columns throw when absent or of the wrong type, so a dropped
 * `.select(...)` column surfaces here instead of printing "undefined"; the
 * status is checked against `properties_status_check` (`propertyStatusSchema`).
 * Nullable columns stay nullable. `property_type` is any text: legacy rows
 * carry values outside the form's list.
 */

import { DiagnosticError } from "#lib/diagnostic-error";
import {
	asRow,
	nullableNumber,
	nullableString,
	requireString,
} from "#lib/row-shape";
import { propertyStatusSchema } from "#lib/validation/properties";
import type { Property } from "#types/core";

/** A property as a picker lists it: the columns `selectOptions` reads. */
export type PropertySelectOption = Pick<
	Property,
	"id" | "name" | "address_line1" | "city" | "state"
>;

/** A property's id and name: the lease-wizard snapshot and the deleted filter options. */
export type PropertyNameSnapshot = Pick<Property, "id" | "name">;

/**
 * A `properties` row (`PROPERTY_SELECT_COLUMNS`, or `.select()` after a
 * write). `search_vector` is never selected by a read and never read by the
 * app, so it is null here whatever the response carries.
 */
export function mapPropertyRow(raw: unknown): Property {
	const mapper = "mapPropertyRow";
	const row = asRow(mapper, raw);
	const status = propertyStatusSchema.safeParse(row.status);
	if (!status.success) {
		throw new DiagnosticError(
			`${mapper}: invalid status '${String(row.status)}' from PostgREST response`,
		);
	}
	return {
		id: requireString(mapper, row, "id"),
		owner_user_id: requireString(mapper, row, "owner_user_id"),
		name: requireString(mapper, row, "name"),
		address_line1: requireString(mapper, row, "address_line1"),
		address_line2: nullableString(mapper, row, "address_line2"),
		city: requireString(mapper, row, "city"),
		state: requireString(mapper, row, "state"),
		postal_code: requireString(mapper, row, "postal_code"),
		country: requireString(mapper, row, "country"),
		property_type: requireString(mapper, row, "property_type"),
		status: status.data,
		date_sold: nullableString(mapper, row, "date_sold"),
		sale_price: nullableNumber(mapper, row, "sale_price"),
		acquisition_cost: nullableNumber(mapper, row, "acquisition_cost"),
		acquisition_date: nullableString(mapper, row, "acquisition_date"),
		created_at: nullableString(mapper, row, "created_at"),
		updated_at: nullableString(mapper, row, "updated_at"),
		search_vector: null,
	};
}

/** A picker's property (`selectOptions`: id, name, address_line1, city, state). */
export function mapPropertySelectOption(raw: unknown): PropertySelectOption {
	const mapper = "mapPropertySelectOption";
	const row = asRow(mapper, raw);
	return {
		id: requireString(mapper, row, "id"),
		name: requireString(mapper, row, "name"),
		address_line1: requireString(mapper, row, "address_line1"),
		city: requireString(mapper, row, "city"),
		state: requireString(mapper, row, "state"),
	};
}

/** A property's id and name (`deletedSelectOptions`: id, name). */
export function mapPropertyNameSnapshot(raw: unknown): PropertyNameSnapshot {
	const mapper = "mapPropertyNameSnapshot";
	const row = asRow(mapper, raw);
	return {
		id: requireString(mapper, row, "id"),
		name: requireString(mapper, row, "name"),
	};
}
