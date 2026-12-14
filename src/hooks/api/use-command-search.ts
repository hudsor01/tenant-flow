/**
 * The command palette's record search (L-25, E-02).
 *
 * The palette used to index the six newest properties and tenants, so a
 * maintenance request ("faucet") or any older record was out of its reach.
 * Typing two characters or more now searches every record type through its
 * own factory, five rows each, deleted records excluded: properties (name,
 * city) and tenants (name, email) through their list filters, units by number,
 * leases by tenant name or unit number, maintenance requests by title or
 * description, vendors by name.
 */

import { useQuery } from "@tanstack/react-query";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { vendorQueries } from "#hooks/api/query-keys/vendor-keys";
import { vendorTradeLabel } from "#lib/constants/status-types";
import { formatUnitLabel, formatUnitName } from "#lib/formatters/unit-label";
import type { Tenant } from "#types/core";

/** The shortest query the palette sends to the server. */
export const COMMAND_SEARCH_MIN_LENGTH = 2;

/** The most rows of each record type one search shows. */
const COMMAND_SEARCH_LIMIT = 5;

/** A record as a palette row shows it, and where choosing it goes. */
export interface CommandSearchItem {
	id: string;
	label: string;
	subtitle: string;
	href: string;
}

export type CommandSearchEntity =
	| "properties"
	| "tenants"
	| "units"
	| "leases"
	| "maintenance"
	| "vendors";

export interface CommandSearchGroup {
	entity: CommandSearchEntity;
	heading: string;
	items: CommandSearchItem[];
}

/** A tenant's name, else first and last, else "Unknown". */
export function commandTenantLabel(
	tenant: Pick<Tenant, "name" | "first_name" | "last_name">,
): string {
	const fullName = [tenant.first_name, tenant.last_name]
		.filter((part): part is string => !!part)
		.join(" ")
		.trim();
	return tenant.name || fullName || "Unknown";
}

function joined(...parts: Array<string | null | undefined>): string {
	return parts.filter((part): part is string => !!part).join(" · ");
}

/**
 * The palette's record groups for `term` (already debounced and trimmed by
 * the caller). Below COMMAND_SEARCH_MIN_LENGTH characters nothing is fetched.
 * Groups with no match are left out.
 */
export function useCommandSearch(term: string): {
	groups: CommandSearchGroup[];
	isFetching: boolean;
} {
	const enabled = term.length >= COMMAND_SEARCH_MIN_LENGTH;
	const search = { search: term, limit: COMMAND_SEARCH_LIMIT };

	const properties = useQuery({ ...propertyQueries.list(search), enabled });
	const tenants = useQuery({ ...tenantQueries.list(search), enabled });
	const units = useQuery({ ...unitQueries.list(search), enabled });
	const leases = useQuery({ ...leaseQueries.search(term), enabled });
	const maintenance = useQuery({
		...maintenanceQueries.list(search),
		enabled,
	});
	const vendors = useQuery({ ...vendorQueries.list(search), enabled });

	if (!enabled) return { groups: [], isFetching: false };

	const groups: CommandSearchGroup[] = [
		{
			entity: "properties",
			heading: "Properties",
			items: (properties.data?.data ?? []).map((property) => ({
				id: property.id,
				label: property.name,
				subtitle: [property.city, property.state].filter(Boolean).join(", "),
				href: `/properties/${property.id}`,
			})),
		},
		{
			entity: "tenants",
			heading: "Tenants",
			items: (tenants.data?.data ?? []).map((tenant) => ({
				id: tenant.id,
				label: commandTenantLabel(tenant),
				subtitle: tenant.email ?? "",
				href: `/tenants/${tenant.id}`,
			})),
		},
		{
			// Units have no page of their own; their property's page lists them.
			entity: "units",
			heading: "Units",
			items: (units.data?.data ?? []).map((unit) => ({
				id: unit.id,
				label: formatUnitName(unit.unit_number),
				subtitle: unit.propertyName ?? "",
				href: `/properties/${unit.property_id}`,
			})),
		},
		{
			entity: "leases",
			heading: "Leases",
			items: (leases.data ?? []).map((lease) => ({
				id: lease.id,
				label: lease.tenantName ?? "Lease",
				subtitle: joined(formatUnitLabel(lease.unitNumber), lease.propertyName),
				href: `/leases/${lease.id}`,
			})),
		},
		{
			entity: "maintenance",
			heading: "Maintenance",
			items: (maintenance.data?.data ?? []).map((request) => ({
				id: request.id,
				label: request.title,
				subtitle: joined(
					request.propertyName,
					formatUnitLabel(request.unitNumber),
				),
				href: `/maintenance/${request.id}`,
			})),
		},
		{
			// Vendors have no page of their own; the vendor list holds them.
			entity: "vendors",
			heading: "Vendors",
			items: (vendors.data?.data ?? []).map((vendor) => ({
				id: vendor.id,
				label: vendor.name,
				subtitle: vendorTradeLabel(vendor.trade),
				href: "/maintenance/vendors",
			})),
		},
	];

	return {
		groups: groups.filter((group) => group.items.length > 0),
		isFetching: [properties, tenants, units, leases, maintenance, vendors].some(
			(query) => query.isFetching,
		),
	};
}
