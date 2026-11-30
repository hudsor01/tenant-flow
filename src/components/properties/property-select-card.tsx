"use client";

import { Banknote, Building2, Eye, Home, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Checkbox } from "#components/ui/checkbox";
import { cn } from "#lib/utils";
import { formatCompactCurrency } from "#lib/utils/currency";
import type { PropertyItem } from "./types";

export interface PropertyCardProps {
	property: PropertyItem;
	isSelected?: boolean;
	onSelect?: (id: string) => void;
}

/**
 * PropertyCard - Grid view card for displaying property information
 *
 * Features:
 * - Property image with fallback
 * - Selection checkbox for bulk actions
 * - Unit occupancy stats
 * - Monthly revenue display
 * - View details link
 *
 * The image, the name and View Details all link to the property (QA
 * 2026-11-29 F5: only the button opened it, and it was a button, so cmd-click
 * did nothing). The image link is a duplicate target, so it is hidden from
 * assistive technology and the tab order; the name is the card's link.
 */
export function PropertyCard({
	property,
	isSelected,
	onSelect,
}: PropertyCardProps) {
	const href = `/properties/${property.id}`;
	return (
		<div
			data-testid="property-card"
			className={cn(
				"bg-card border rounded-sm overflow-hidden",
				isSelected && "border-primary ring-2 ring-primary/20",
			)}
		>
			{/* Property Image */}
			<div className="h-44 relative overflow-hidden">
				<Link
					href={href}
					aria-hidden="true"
					tabIndex={-1}
					className="block h-full"
				>
					{property.imageUrl ? (
						<Image
							src={property.imageUrl}
							alt=""
							fill
							className="object-cover"
							sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
						/>
					) : (
						<div className="flex items-center justify-center h-full bg-muted">
							<Building2 className="w-16 h-16 text-muted-foreground" />
						</div>
					)}
				</Link>
				{/* Selection checkbox */}
				{onSelect && (
					<div className="absolute top-2 right-2">
						<Checkbox
							checked={isSelected ?? false}
							onCheckedChange={() => onSelect(property.id)}
							className="bg-background/80"
							aria-label={`Select ${property.name}`}
						/>
					</div>
				)}
			</div>

			{/* Content */}
			<div className="p-4">
				{/* The link is the box that truncates: an inline link inside a
				    truncating h3 was clipped but ran past the card at 320px. */}
				<h3 className="font-semibold text-foreground mb-1">
					<Link
						href={href}
						className="block truncate hover:underline"
						title={property.name}
					>
						{property.name}
					</Link>
				</h3>
				<div className="flex items-center gap-1.5 text-sm text-muted-foreground mb-4">
					<MapPin className="w-3.5 h-3.5 shrink-0" />
					<span className="truncate">
						{property.addressLine1}, {property.city}
					</span>
				</div>

				{/* Stats Row */}
				<div className="flex items-center justify-between text-xs border-t border-border pt-4">
					<div className="text-center">
						<p className="text-muted-foreground mb-1">Units</p>
						<div className="flex items-center justify-center gap-1">
							<Home className="w-3.5 h-3.5 text-primary" />
							<span className="font-semibold text-foreground">
								{property.occupiedUnits}/{property.totalUnits}
							</span>
						</div>
					</div>
					<div className="w-px h-8 bg-border" />
					<div className="text-center">
						<p className="text-muted-foreground mb-1">Occupancy</p>
						<span className="font-semibold text-foreground">
							{property.occupancyRate.toFixed(0)}%
						</span>
					</div>
					<div className="w-px h-8 bg-border" />
					<div className="text-center">
						<p className="text-muted-foreground mb-1">Occupied Rent</p>
						<div className="flex items-center justify-center gap-1">
							<Banknote className="w-3.5 h-3.5 text-success-text" />
							<span className="font-semibold text-foreground">
								{formatCompactCurrency(property.monthlyRevenue)}
							</span>
						</div>
					</div>
				</div>

				{/* View Button */}
				<Link
					href={href}
					className="w-full mt-4 py-2.5 text-sm font-medium text-primary-text border border-primary/20 bg-primary/5 hover:bg-primary hover:text-primary-foreground hover:border-primary rounded-sm transition-all duration-200 flex items-center justify-center gap-2 group/btn min-h-11 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
					aria-label={`View details for ${property.name}`}
				>
					<Eye className="w-4 h-4 group-hover/btn:scale-110 transition-transform" />
					View Details
				</Link>
			</div>
		</div>
	);
}
