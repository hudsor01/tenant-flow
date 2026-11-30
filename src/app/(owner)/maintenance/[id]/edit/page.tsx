"use client";

import { useQuery } from "@tanstack/react-query";
import { use } from "react";
import { MaintenanceForm } from "#components/maintenance/maintenance-form.client";
import { FormPage } from "#components/shared/form-page";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Skeleton } from "#components/ui/skeleton";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";

interface MaintenanceEditPageProps {
	params: Promise<{ id: string }>;
}

export default function MaintenanceEditPage({
	params,
}: MaintenanceEditPageProps) {
	const { id } = use(params);
	const {
		data: request,
		isLoading,
		error,
	} = useQuery(maintenanceQueries.detail(id));

	return (
		<FormPage
			title="Edit Maintenance Request"
			description="Update the request's details, priority and status"
		>
			{isLoading ? (
				<Skeleton className="h-96 w-full rounded-xl" />
			) : error ? (
				<OwnerErrorBox
					title="Error Loading Request"
					message="Failed to load maintenance request"
				/>
			) : request ? (
				<MaintenanceForm mode="edit" request={request} />
			) : (
				<p className="text-muted-foreground">Maintenance request not found</p>
			)}
		</FormPage>
	);
}
