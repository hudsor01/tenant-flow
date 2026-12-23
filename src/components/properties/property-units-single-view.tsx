"use client";

import { Banknote, Bath, Bed, Home, Pencil, Plus, Ruler } from "lucide-react";
import Link from "next/link";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import type { Unit, UnitStatus } from "#types/core";
import {
	formatUnitCurrency,
	statusConfig,
} from "./property-units-table-config";

interface SingleUnitNoDataProps {
	/** Names the units region (PropertyUnitsTable). */
	titleId?: string;
	/** The create route for this property (C-02). */
	addUnitHref: string;
	/** "Several units": show Add Unit and Import Units. */
	onSeveral: () => void;
}

/**
 * A single-unit type with no unit: the type only suggests one, so the card
 * asks (UX-5).
 */
export function SingleUnitNoData({
	titleId,
	addUnitHref,
	onSeveral,
}: SingleUnitNoDataProps) {
	return (
		<Card>
			<CardHeader>
				<CardTitle id={titleId} className="flex items-center gap-2">
					<Home className="size-5" aria-hidden="true" />
					Unit Details
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4">
				<p className="text-sm text-muted-foreground">
					No units yet. Does this property have one unit or several?
				</p>
				<div className="flex flex-wrap gap-2">
					<Button asChild variant="outline" className="min-h-11">
						<Link href={addUnitHref}>One unit</Link>
					</Button>
					<Button
						type="button"
						variant="outline"
						className="min-h-11"
						onClick={onSeveral}
					>
						Several units
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}

interface SingleUnitCardProps {
	unit: Unit;
	/** Names the units region (PropertyUnitsTable). */
	titleId?: string;
}

export function SingleUnitCard({ unit, titleId }: SingleUnitCardProps) {
	const status = (unit.status as UnitStatus) || "available";
	const config = statusConfig[status];
	const StatusIcon = config.icon;

	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
				{/* L-13: the card names its unit, as the unit table's rows do. */}
				<CardTitle id={titleId} className="flex items-center gap-2">
					<Home className="size-5" aria-hidden="true" />
					Unit Details
					{unit.unit_number ? (
						<span className="font-normal text-muted-foreground">
							<span aria-hidden="true">·</span> {unit.unit_number}
						</span>
					) : null}
				</CardTitle>
				<div className="flex flex-wrap items-center gap-2">
					{/* C-05: "Edit unit", not a bare "Edit" beside the header's
					    "Edit property". */}
					<Button
						asChild
						variant="outline"
						size="sm"
						className="gap-2 min-h-11"
					>
						<Link
							href={`/units/${unit.id}/edit?property=${encodeURIComponent(unit.property_id)}`}
						>
							<Pencil className="size-4" aria-hidden="true" />
							Edit unit
						</Link>
					</Button>
					<Button
						asChild
						variant="outline"
						size="sm"
						className="gap-2 min-h-11"
					>
						<Link
							href={`/units/new?property=${encodeURIComponent(unit.property_id)}`}
						>
							<Plus className="size-4" aria-hidden="true" />
							Add another unit
						</Link>
					</Button>
				</div>
			</CardHeader>
			<CardContent>
				<div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
					{unit.bedrooms !== null ? (
						<span className="flex items-center gap-1.5">
							<Bed className="size-4 text-muted-foreground" />
							{unit.bedrooms} bed
						</span>
					) : null}
					{unit.bathrooms !== null ? (
						<span className="flex items-center gap-1.5">
							<Bath className="size-4 text-muted-foreground" />
							{unit.bathrooms} bath
						</span>
					) : null}
					{unit.square_feet ? (
						<span className="flex items-center gap-1.5">
							<Ruler className="size-4 text-muted-foreground" />
							{unit.square_feet.toLocaleString()} sqft
						</span>
					) : null}
					<span className="flex items-center gap-1.5">
						<Banknote className="size-4 text-muted-foreground" />
						{unit.rent_amount > 0
							? `${formatUnitCurrency(unit.rent_amount)}/mo`
							: "Rent not set"}
					</span>
					<Badge variant={config.variant}>
						<StatusIcon className="size-3" />
						{config.label}
					</Badge>
				</div>
			</CardContent>
		</Card>
	);
}
