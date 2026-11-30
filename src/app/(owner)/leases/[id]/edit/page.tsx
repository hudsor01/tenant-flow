"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { use, useEffect } from "react";
import { LeaseForm } from "#components/leases/lease-form";
import { isLeaseTermsLocked } from "#components/leases/lease-terms-lock";
import { FormPage } from "#components/shared/form-page";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Skeleton } from "#components/ui/skeleton";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";

interface LeaseEditPageProps {
	params: Promise<{ id: string }>;
}

export default function LeaseEditPage({ params }: LeaseEditPageProps) {
	const { id } = use(params);
	const router = useRouter();
	const { data: lease, isLoading, error } = useQuery(leaseQueries.detail(id));

	// Route-level terms-lock gate (defense-in-depth with the lease-header Edit
	// gate + the 26-06 server trigger): once the lease is pending_signature or
	// tenant_signed_at is set, a typed/bookmarked edit URL must NOT render the
	// editable term form. Bounce to the read-only detail where the header shows
	// the locked state.
	const termsLocked = lease ? isLeaseTermsLocked(lease) : false;
	useEffect(() => {
		if (termsLocked) {
			router.replace(`/leases/${id}`);
		}
	}, [termsLocked, router, id]);

	return (
		<FormPage title="Edit Lease" description="Update lease details">
			{/* A locked lease's redirect to its detail is in flight: the skeleton
			    keeps the editable term form from flashing for it. */}
			{isLoading || termsLocked ? (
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
