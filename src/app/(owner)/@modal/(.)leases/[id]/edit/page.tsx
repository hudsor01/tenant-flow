"use client";

import { useQuery } from "@tanstack/react-query";
import { notFound, useRouter } from "next/navigation";
import { use } from "react";
import { LeaseForm } from "#components/leases/lease-form";
import { RouteModal } from "#components/ui/route-modal";
import { Skeleton } from "#components/ui/skeleton";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";

/**
 * Edit Lease Modal (Intercepting Route)
 *
 * Mirrors the full page at /leases/[id]/edit: it opens for every lease, and
 * a signed or out-for-signature lease's locked terms render disabled with
 * the reason (QA 2026-11-29 F35; it used to bounce such a lease to its
 * detail).
 *
 * LeaseForm's edit path performs no navigation of its own, so the modal
 * supplies `onSuccess={() => router.back()}` to dismiss itself on save.
 */
export default function EditLeaseModal({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = use(params);
	const router = useRouter();
	const { data: lease, isLoading, error } = useQuery(leaseQueries.detail(id));

	if (error) {
		notFound();
	}

	return (
		<RouteModal
			size="wide"
			title="Edit Lease"
			description="Update lease details"
		>
			{isLoading ? (
				<Skeleton className="h-96 w-full rounded-xl" />
			) : lease ? (
				<LeaseForm mode="edit" lease={lease} onSuccess={() => router.back()} />
			) : null}
		</RouteModal>
	);
}
