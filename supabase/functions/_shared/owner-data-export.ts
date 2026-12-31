/**
 * The owner tables of the GDPR Article 20 export (`export-user-data`), read
 * in full (66.4-22 review cycle 4). Each table was one `.limit(10000)` read,
 * which PostgREST cut at its max_rows (1000) without a word, and a failed
 * read fell back to `[]`: an owner past 1000 expenses, or any read that
 * failed, got a file that silently lacked rows. Each table now reads in
 * keyset pages on id through `readAllPages`, and a failed page fails the
 * export (the function answers 500) instead of writing an incomplete file.
 *
 * Value-import-free, so tsc and Vitest load it beside Deno: the pager
 * (`readAllPages`) is passed in, and the query crosses in as a page reader
 * (`OwnerExportPageReader`), so the test runs the real pager over a fake
 * table and the function keeps its admin client.
 */

import type { readAllPages } from "./read-all-pages.ts";

/** PostgREST's max_rows (`POSTGREST_MAX_ROWS` in `read-all-pages.ts`). */
const PAGE_SIZE = 1000;

/**
 * The tables exported, each with the columns it exports (`id` first). Not
 * every owner table: the rent ledger (rent_charges, rent_receipts),
 * inspections, vendors and rental applications are left out, as the help
 * article and the privacy policy say.
 */
const OWNER_EXPORT_TABLES = {
	properties:
		"id, name, address_line1, address_line2, city, state, postal_code, property_type, status, created_at",
	units:
		"id, unit_number, bedrooms, bathrooms, rent_amount, status, property_id",
	leases:
		"id, lease_status, start_date, end_date, rent_amount, security_deposit, created_at",
	tenants:
		"id, first_name, last_name, name, email, phone, status, date_of_birth, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship, created_at",
	maintenance_requests: "id, title, description, status, priority, created_at",
	documents: "id, document_type, file_path, created_at",
	// Every expense by owner, not through maintenance requests: since 66.4 an
	// expense need not belong to a request (a tax bill, a mortgage payment).
	expenses:
		"id, amount, vendor_name, category, description, expense_date, property_id, unit_id, maintenance_request_id, recurrence_id, split_id, status, created_at",
	expense_recurrences:
		"id, property_id, unit_id, category, vendor_name, amount, description, frequency, start_date, end_date, next_due_date, active, created_at, updated_at",
	// The communication log (phase 67): the owner's own notes and sent emails.
	tenant_communications:
		"id, tenant_id, channel, occurred_at, subject, body, sent_to, email_status, created_at",
	property_key_dates:
		"id, property_id, kind, label, due_date, repeat_months, notes, document_id, completed_on, last_completed_on, created_at",
} as const;

type OwnerExportTable = keyof typeof OWNER_EXPORT_TABLES;

/** An exported row: its id, which pages the read, and its columns. */
type ExportRow = { id: string } & Record<string, unknown>;

/**
 * One keyset page of one owner table, as the function reads it with its
 * admin client:
 *
 *   supabase.from(table).select(columns).eq("owner_user_id", <the validated
 *   owner>)[.gt("id", afterId)].order("id", { ascending: true }).limit(limit)
 *
 * The admin client bypasses RLS, so the owner filter is the boundary. A
 * reader, not the client, crosses into this module: supabase-js's builder
 * types are too deep to check against a structural slice of them (TS2589).
 */
export type OwnerExportPageReader = (page: {
	readonly table: OwnerExportTable;
	readonly columns: string;
	readonly afterId: string | null;
	readonly limit: number;
}) => PromiseLike<{ data: unknown[] | null; error: unknown }>;

function exportRow(table: string, row: unknown): ExportRow {
	if (
		typeof row !== "object" ||
		row === null ||
		!("id" in row) ||
		typeof row.id !== "string"
	) {
		throw new Error(`owner data export: a ${table} row has no string id`);
	}
	return { ...row, id: row.id };
}

/** Every row of one owner table, in keyset pages on id. */
function readOwnerTable(
	pager: typeof readAllPages,
	readPage: OwnerExportPageReader,
	table: OwnerExportTable,
): Promise<ExportRow[]> {
	return pager(async (afterId) => {
		const { data, error } = await readPage({
			table,
			columns: OWNER_EXPORT_TABLES[table],
			afterId,
			limit: PAGE_SIZE,
		});
		if (error) throw error;
		return (data ?? []).map((row) => exportRow(table, row));
	}, PAGE_SIZE);
}

/**
 * Every exported table of the owner's, in `OWNER_EXPORT_TABLES` order. The
 * tables read side by side; each table's pages read in turn. Any failed
 * page rejects the whole export.
 */
export async function readOwnerExportTables(
	pager: typeof readAllPages,
	readPage: OwnerExportPageReader,
): Promise<Record<OwnerExportTable, ExportRow[]>> {
	const read = (table: OwnerExportTable) =>
		readOwnerTable(pager, readPage, table);
	const [
		properties,
		units,
		leases,
		tenants,
		maintenance_requests,
		documents,
		expenses,
		expense_recurrences,
		tenant_communications,
		property_key_dates,
	] = await Promise.all([
		read("properties"),
		read("units"),
		read("leases"),
		read("tenants"),
		read("maintenance_requests"),
		read("documents"),
		read("expenses"),
		read("expense_recurrences"),
		read("tenant_communications"),
		read("property_key_dates"),
	]);
	return {
		properties,
		units,
		leases,
		tenants,
		maintenance_requests,
		documents,
		expenses,
		expense_recurrences,
		tenant_communications,
		property_key_dates,
	};
}
