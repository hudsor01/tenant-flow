/**
 * The one-spreadsheet import (phase 75): the account's records its rows are
 * matched against, and the one call that saves them all or not at all.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { DiagnosticError } from "#lib/diagnostic-error";
import type {
	AccountRecords,
	Portfolio,
} from "#lib/portfolio-import/build-portfolio";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { jsonObject } from "#lib/rpc-shape";
import { allRows } from "#lib/supabase/all-rows";
import { createClient } from "#lib/supabase/client";
import type { Database, Json } from "#types/supabase";
import { mutationKeys } from "../mutation-keys";

const DOMAIN = "portfolio import";

export interface ImportedCounts {
	properties: number;
	units: number;
	tenants: number;
	leases: number;
}

export interface PortfolioImportInput {
	portfolio: Portfolio;
	/** The day rent tracking starts, `YYYY-MM-DD`; null to start it later. */
	trackingStart: string | null;
}

function readCount(value: Json | undefined): number {
	if (typeof value !== "number") {
		throw new DiagnosticError("import_portfolio returned no count");
	}
	return value;
}

/** The function takes lists of plain objects; the generated type is `Json`. */
const toJson = <T extends object>(records: readonly T[]): Json[] =>
	records.map((record) => Object.fromEntries(Object.entries(record)));

const portfolioImportKeys = {
	all: ["portfolio-import"] as const,
	records: () => [...portfolioImportKeys.all, "records"] as const,
};

export const portfolioImportQueries = {
	/** RLS scopes each read to the owner. Read afresh for each file. */
	records: () =>
		queryOptions({
			queryKey: portfolioImportKeys.records(),
			queryFn: async (): Promise<AccountRecords> => {
				const supabase = createClient();
				const [properties, units, tenants, leases] = await Promise.all([
					allRows(DOMAIN, (from, to) =>
						supabase
							.from("properties")
							.select("id, name, address_line1, postal_code")
							.neq("status", "inactive")
							.order("id")
							.range(from, to),
					),
					allRows(DOMAIN, (from, to) =>
						supabase
							.from("units")
							.select("id, property_id, unit_number, rent_amount")
							.neq("status", "inactive")
							.order("id")
							.range(from, to),
					),
					allRows(DOMAIN, (from, to) =>
						supabase
							.from("tenants")
							.select("id, name, first_name, last_name, email")
							.neq("status", "inactive")
							.order("id")
							.range(from, to),
					),
					allRows(DOMAIN, (from, to) =>
						supabase
							.from("leases")
							.select(
								"id, unit_id, lease_status, start_date, end_date, rent_amount, primary_tenant_id",
							)
							.neq("lease_status", "inactive")
							.order("id")
							.range(from, to),
					),
				]);
				// Deleting a property leaves its units: they are not in the account,
				// and the plan's limit doesn't count them.
				const listed = new Set(properties.map(({ id }) => id));
				return {
					properties,
					units: units.filter(({ property_id }) => listed.has(property_id)),
					tenants,
					leases,
				};
			},
			staleTime: 0,
		}),
};

export const portfolioImportMutations = {
	save: () =>
		mutationOptions<ImportedCounts, Error, PortfolioImportInput>({
			mutationKey: mutationKeys.portfolioImport.save,
			mutationFn: async ({ portfolio, trackingStart }) => {
				const args: Database["public"]["Functions"]["import_portfolio"]["Args"] =
					{
						p_properties: toJson(portfolio.properties),
						p_units: toJson(portfolio.units),
						p_tenants: toJson(portfolio.tenants),
						p_leases: toJson(portfolio.leases),
						...(trackingStart ? { p_tracking_start: trackingStart } : {}),
					};
				const { data, error } = await createClient().rpc(
					"import_portfolio",
					args,
				);
				if (error) handlePostgrestError(error, DOMAIN);
				const counts = jsonObject<Record<string, Json>>(data);
				return {
					properties: readCount(counts["properties"]),
					units: readCount(counts["units"]),
					tenants: readCount(counts["tenants"]),
					leases: readCount(counts["leases"]),
				};
			},
		}),
};
