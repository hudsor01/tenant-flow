"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { use } from "react";
import { DeletedRecord } from "#components/shared/deleted-record";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { PropertyDetails } from "../property-details.client";

function PropertyDetailSkeleton() {
	return (
		<div className="space-y-6">
			{/* Header skeleton */}
			<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
				<div className="space-y-2">
					<Skeleton className="h-8 w-64" />
					<Skeleton className="h-4 w-80" />
					<Skeleton className="h-4 w-48" />
				</div>
				<div className="flex gap-2">
					<Skeleton className="h-11 w-20" />
					<Skeleton className="h-11 w-11" />
				</div>
			</div>

			{/* Units section skeleton */}
			<Card>
				<CardHeader>
					<Skeleton className="h-6 w-32" />
				</CardHeader>
				<CardContent className="space-y-3">
					<Skeleton className="h-10 w-full" />
					<Skeleton className="h-10 w-full" />
					<Skeleton className="h-10 w-full" />
				</CardContent>
			</Card>

			{/* Images section skeleton */}
			<Card>
				<CardHeader>
					<Skeleton className="h-6 w-40" />
				</CardHeader>
				<CardContent>
					<div className="grid grid-cols-2 md:grid-cols-3 gap-4">
						<Skeleton className="h-32 w-full" />
						<Skeleton className="h-32 w-full" />
						<Skeleton className="h-32 w-full" />
					</div>
				</CardContent>
			</Card>
		</div>
	);
}

/**
 * The id is this page's own `params`, never `useParams()`: Next merges that
 * over every parallel route, so with the Edit Unit modal open over this page
 * it returned the unit's id and the page read "Property not found" (UX-7).
 */
export default function PropertyDetailPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = use(params);

	const {
		data: property,
		isLoading,
		isError,
	} = useQuery(propertyQueries.detail(id));

	if (isLoading) {
		return <PropertyDetailSkeleton />;
	}

	if (isError || !property) {
		return (
			<div className="flex-col-center space-y-4 text-center section-spacing-compact">
				<div className="text-2xl">Property not found</div>
				<Button asChild>
					<Link href="/properties">Back to Properties</Link>
				</Button>
			</div>
		);
	}

	if (property.status === "inactive") {
		return (
			<DeletedRecord
				noun="property"
				listHref="/properties"
				listLabel="Properties"
			/>
		);
	}

	return <PropertyDetails property={property} />;
}
