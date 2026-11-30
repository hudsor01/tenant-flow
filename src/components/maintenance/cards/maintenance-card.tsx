"use client";

import { HardHat, MapPin, User } from "lucide-react";
import Link from "next/link";
import type { MouseEvent } from "react";
import {
	MaintenanceAgingBadge,
	MaintenancePriorityBadge,
} from "#components/maintenance/maintenance-badges";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { formatUnitLabel } from "#lib/formatters/unit-label";

interface MaintenanceCardProps {
	request: MaintenanceListRow;
	isDragging?: boolean;
	onView?: ((id: string) => void) | undefined;
}

export function MaintenanceCard({
	request,
	isDragging,
	onView,
}: MaintenanceCardProps) {
	const propertyName = request.propertyName ?? "Unknown Property";
	const { unitNumber, tenantName, vendorName } = request;

	const handleClick = (e: MouseEvent) => {
		if (onView) {
			e.preventDefault();
			onView(request.id);
		}
	};

	const cardContent = (
		<div
			className={`w-full bg-card border border-border rounded-lg p-4 text-left hover:border-primary/50 hover:shadow-sm transition-all group ${
				isDragging ? "opacity-50 shadow-lg" : ""
			}`}
		>
			{/* Card Header */}
			<div className="flex items-start justify-between gap-2 mb-3">
				<h4 className="font-medium text-foreground text-sm leading-tight group-hover:text-primary-text transition-colors line-clamp-2">
					{request.title ?? request.description}
				</h4>
			</div>

			{/* Property Info */}
			<div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3">
				<MapPin className="w-3 h-3 shrink-0" />
				<span className="truncate">
					{propertyName}
					{unitNumber && ` · ${formatUnitLabel(unitNumber)}`}
				</span>
			</div>

			{/* Card Footer - Priority and Aging */}
			<div className="flex items-center justify-between gap-2">
				<MaintenancePriorityBadge priority={request.priority} />
				<MaintenanceAgingBadge createdAt={request.created_at} />
			</div>

			{/* Tenant and vendor */}
			{(tenantName || vendorName) && (
				<div className="mt-3 pt-3 border-t border-border space-y-2">
					{tenantName && (
						<div className="flex items-center gap-2">
							<div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
								<User className="w-2.5 h-2.5 text-primary" />
							</div>
							<span className="text-xs text-muted-foreground truncate">
								{tenantName}
							</span>
						</div>
					)}
					{vendorName && (
						<div className="flex items-center gap-2">
							<div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
								<HardHat
									className="w-2.5 h-2.5 text-primary"
									aria-hidden="true"
								/>
							</div>
							<span className="sr-only">Vendor:</span>
							<span className="text-xs text-muted-foreground truncate">
								{vendorName}
							</span>
						</div>
					)}
				</div>
			)}
		</div>
	);

	if (onView) {
		return (
			<button onClick={handleClick} className="w-full">
				{cardContent}
			</button>
		);
	}

	return (
		<Link href={`/maintenance/${request.id}`} className="block">
			{cardContent}
		</Link>
	);
}
