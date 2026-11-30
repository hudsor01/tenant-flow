"use client";

import { useQuery } from "@tanstack/react-query";
import { use } from "react";
import { PropertyForm } from "#components/properties/property-form.client";
import { FormPage } from "#components/shared/form-page";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Skeleton } from "#components/ui/skeleton";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";

export default function EditPropertyPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = use(params);
	const {
		data: property,
		isLoading,
		error,
	} = useQuery(propertyQueries.detail(id));

	return (
		<FormPage title="Edit Property" description="Update property information">
			{isLoading ? (
				<Skeleton className="h-96 w-full rounded-xl" />
			) : error ? (
				<OwnerErrorBox
					title="Error Loading Property"
					message="Failed to load property"
				/>
			) : property ? (
				<PropertyForm mode="edit" property={property} showSuccessState={true} />
			) : (
				<p className="text-muted-foreground">Property not found</p>
			)}
		</FormPage>
	);
}
