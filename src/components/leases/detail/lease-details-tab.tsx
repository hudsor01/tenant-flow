import { Building, Calendar, User } from "lucide-react";
import { Card, CardContent } from "#components/ui/card";
import { EXPIRING_LEASE_WINDOW_DAYS } from "#hooks/api/query-keys/lease-keys";
import { MONTH_TO_MONTH_LABEL } from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { formatUnitName } from "#lib/formatters/unit-label";
import { cn } from "#lib/utils";
import type { Lease } from "#types/core";
import {
	getDaysUntilExpiry,
	hasLeaseStarted,
	leasePeriodStatus,
} from "./lease-detail-utils";

interface TenantInfo {
	email?: string | null | undefined;
	first_name?: string | null | undefined;
	last_name?: string | null | undefined;
	name?: string | null | undefined;
}

interface UnitInfo {
	unit_number?: string | null | undefined;
	bedrooms?: number | null | undefined;
	bathrooms?: number | null | undefined;
	square_feet?: number | null | undefined;
	property_id: string;
}

interface LeaseDetailsTabProps {
	lease: Lease;
	tenant: TenantInfo | null | undefined;
	unit: UnitInfo | null | undefined;
}

export function LeaseDetailsTab({ lease, tenant, unit }: LeaseDetailsTabProps) {
	const daysUntilExpiry = getDaysUntilExpiry(lease.end_date);
	// A lease that has not started is not expiring, however short its term:
	// "Starts in N days" stays muted.
	const isExpiringSoon =
		hasLeaseStarted(lease.start_date) &&
		daysUntilExpiry !== null &&
		daysUntilExpiry > 0 &&
		daysUntilExpiry <= EXPIRING_LEASE_WINDOW_DAYS;
	// Ending a lease dates it today, which read "Expires today".
	const periodStatus =
		lease.lease_status === "terminated"
			? "Ended"
			: leasePeriodStatus(lease.start_date, lease.end_date);

	const tenantFullName =
		tenant?.first_name || tenant?.last_name
			? `${tenant?.first_name ?? ""} ${tenant?.last_name ?? ""}`.trim()
			: tenant?.name;
	const unitSpecs = unit ? unitSpecLine(unit) : null;

	return (
		// The Card pads itself (py-6, CardContent px-6); a v3 p-6 here doubled
		// the top and bottom to 48px. mb-0 on every paragraph: each row's lines
		// sit in a flex item, where the base `p` margin stays inside it (16px
		// between the two lines and under them), and the last section's
		// paragraph would stand 16px above the card's own padding.
		<Card>
			<CardContent className="space-y-6">
				{/* Lease Period */}
				<section>
					<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
						Lease Period
					</h3>
					<div className="flex items-center gap-4 p-4 rounded-lg border bg-muted/20">
						<Calendar className="w-8 h-8 text-primary" />
						<div>
							<p className="mb-0 font-medium">
								{formatDate(lease.start_date)} -{" "}
								{formatDate(lease.end_date, { fallback: MONTH_TO_MONTH_LABEL })}
							</p>
							{periodStatus !== null && (
								<p
									className={cn(
										"mb-0 text-sm",
										isExpiringSoon
											? "text-warning-text"
											: "text-muted-foreground",
									)}
								>
									{periodStatus}
								</p>
							)}
						</div>
					</div>
				</section>

				{/* Tenant Info */}
				<section>
					<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
						Tenant
					</h3>
					{tenant ? (
						<div className="flex items-center gap-4 p-4 rounded-lg border bg-muted/20">
							<div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
								<User className="w-5 h-5 text-primary" />
							</div>
							<div>
								<p className="mb-0 font-medium">
									{tenantFullName || "Unknown"}
								</p>
								{tenant.email ? (
									<p className="mb-0 text-sm text-muted-foreground">
										{tenant.email}
									</p>
								) : null}
							</div>
						</div>
					) : (
						<p className="mb-0 text-muted-foreground p-4 border rounded-lg bg-muted/10">
							No tenant assigned to this lease
						</p>
					)}
				</section>

				{/* Unit Info */}
				<section>
					<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
						Unit
					</h3>
					{unit ? (
						<div className="flex items-center gap-4 p-4 rounded-lg border bg-muted/20">
							<div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
								<Building className="w-5 h-5 text-primary" />
							</div>
							<div>
								{/* "Unit 4B", or a named unit bare (QA 2026-11-29 F37). */}
								<p className="mb-0 font-medium">
									{formatUnitName(unit.unit_number)}
								</p>
								{unitSpecs && (
									<p className="mb-0 text-sm text-muted-foreground">
										{unitSpecs}
									</p>
								)}
							</div>
						</div>
					) : (
						<p className="mb-0 text-muted-foreground p-4 border rounded-lg bg-muted/10">
							No unit linked to this lease
						</p>
					)}
				</section>
			</CardContent>
		</Card>
	);
}

/**
 * "2 beds, 1 bath | 900 sq ft" from the parts the unit has; null when it has
 * none. It wrote " bed,  bath" for a unit with neither count.
 */
function unitSpecLine(unit: UnitInfo): string | null {
	const rooms = [
		typeof unit.bedrooms === "number"
			? formatCount(unit.bedrooms, "bed")
			: null,
		typeof unit.bathrooms === "number"
			? formatCount(unit.bathrooms, "bath")
			: null,
	]
		.filter((part): part is string => part !== null)
		.join(", ");
	const area = unit.square_feet
		? `${unit.square_feet.toLocaleString()} sq ft`
		: "";
	return [rooms, area].filter((part) => part !== "").join(" | ") || null;
}
