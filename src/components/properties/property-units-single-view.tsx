"use client";

import { Bath, Bed, DollarSign, Home, Pencil, Ruler } from "lucide-react";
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
	/** The create route for this property (C-02). */
	addUnitHref: string;
}

export function SingleUnitNoData({ addUnitHref }: SingleUnitNoDataProps) {
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Home className="size-5" />
					Unit Details
				</CardTitle>
			</CardHeader>
			<CardContent>
				<p className="mb-0 text-sm text-muted-foreground">
					No unit configured yet.{" "}
					<Link
						href={addUnitHref}
						className="text-primary-text hover:underline"
					>
						Set up unit details
					</Link>
				</p>
			</CardContent>
		</Card>
	);
}

interface SingleUnitCardProps {
	unit: Unit;
}

export function SingleUnitCard({ unit }: SingleUnitCardProps) {
	const status = (unit.status as UnitStatus) || "available";
	const config = statusConfig[status];
	const StatusIcon = config.icon;

	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				{/* L-13: the card names its unit, as the unit table's rows do. */}
				<CardTitle className="flex items-center gap-2">
					<Home className="size-5" aria-hidden="true" />
					Unit Details
					{unit.unit_number ? (
						<span className="font-normal text-muted-foreground">
							<span aria-hidden="true">·</span> {unit.unit_number}
						</span>
					) : null}
				</CardTitle>
				{/* C-05: "Edit unit", not a bare "Edit" beside the header's
					    "Edit property". */}
				<Button asChild variant="outline" size="sm" className="gap-2 min-h-11">
					<Link
						href={`/units/${unit.id}/edit?property=${encodeURIComponent(unit.property_id)}`}
					>
						<Pencil className="size-4" aria-hidden="true" />
						Edit unit
					</Link>
				</Button>
			</CardHeader>
			<CardContent>
				<div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
					<span className="flex items-center gap-1.5">
						<Bed className="size-4 text-muted-foreground" />
						{unit.bedrooms ?? 0} bed
					</span>
					<span className="flex items-center gap-1.5">
						<Bath className="size-4 text-muted-foreground" />
						{unit.bathrooms ?? 0} bath
					</span>
					{unit.square_feet ? (
						<span className="flex items-center gap-1.5">
							<Ruler className="size-4 text-muted-foreground" />
							{unit.square_feet.toLocaleString()} sqft
						</span>
					) : null}
					<span className="flex items-center gap-1.5">
						<DollarSign className="size-4 text-muted-foreground" />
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
