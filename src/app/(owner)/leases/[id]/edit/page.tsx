"use client";

import { useQuery } from "@tanstack/react-query";
import { use } from "react";
import { LeaseForm } from "#components/leases/lease-form";
import { FormPage } from "#components/shared/form-page";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Skeleton } from "#components/ui/skeleton";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";

interface LeaseEditPageProps {
	params: Promise<{ id: string }>;
}

/**
 * The lease edit page. It opens for every lease: a signed or out-for-
 * signature lease's locked terms render disabled with the reason, and the
 * rest (pets, occupants, utilities, rules, and for a signed lease its dates)
 * stay editable (QA 2026-11-29 F35). It used to bounce such a lease to its
 * detail, so none of those could be changed once it went out for signature.
 * The 26-06 server trigger stays the backstop.
 */
export default function LeaseEditPage({ params }: LeaseEditPageProps) {
	const { id } = use(params);
	const { data: lease, isLoading, error } = useQuery(leaseQueries.detail(id));

	return (
		<FormPage title="Edit Lease" description="Update lease details">
			{isLoading ? (
				<Skeleton className="h-96 w-full rounded-xl" />
			) : error ? (
				<OwnerErrorBox
					title="Error Loading Lease"
					message="Failed to load lease"
				/>
			) : lease ? (
				<LeaseForm
					mode="edit"
					lease={lease}
					onSuccess={() => {
						window.history.back();
					}}
				/>
			) : (
				<p className="text-muted-foreground">Lease not found</p>
			)}
		</FormPage>
	);
}
