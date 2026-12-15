/**
 * Tenant Mutation Hooks
 * TanStack Query mutation hooks for tenant management.
 * Split from use-tenant.ts for the 300-line file size rule.
 *
 * mutationFn logic lives in tenantMutations factories (query-keys/tenant-mutation-options.ts).
 * This file spreads factories and adds onSuccess/onError/onSettled callbacks.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { handleMutationSuccess } from "#lib/mutation-error-handler";
import { incrementVersion } from "#lib/utils/optimistic-locking";
import type { TenantUpdateInput } from "#lib/validation/tenants";
import type {
	Tenant,
	TenantWithLeaseInfo,
	TenantWithLeaseInfoWithVersion,
} from "#types/core";
import { leaseQueries } from "./query-keys/lease-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { tenantMutations } from "./query-keys/tenant-mutation-options";

/**
 * Create tenant mutation
 * Landlord-managed tenants are records; create writes owner_user_id + contact
 * fields, never user_id (tenants are not auth users).
 */
export function useCreateTenantMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				tenantQueries.lists(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			successMessage: "Tenant created successfully",
			errorContext: "Create tenant",
		}),
	});
}

/** Update tenant mutation */
export function useUpdateTenantMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantMutations.update(),
		...createMutationCallbacks<Tenant, { id: string; data: TenantUpdateInput }>(
			queryClient,
			{
				// update() returns a base Tenant (no lease embed), so it must NOT be
				// written into the enriched detail/withLease caches (superset rule).
				// The tenant detail page reads withLease(id) — invalidate both keys so
				// saved edits refetch through the lease-carrying queryFn.
				invalidate: ({ id }) => [
					tenantQueries.lists(),
					tenantQueries.detail(id).queryKey,
					tenantQueries.withLease(id).queryKey,
					// Lease lists, details, search and the ending-soon card all print
					// the tenant's name; all() covers every one (expiring() included).
					leaseQueries.all(),
					ownerDashboardKeys.all,
					rentRollKeys.all,
				],
				successMessage: "Tenant updated successfully",
				errorContext: "Update tenant",
			},
		),
	});
}

/**
 * Delete tenant mutation
 * Soft-delete: sets tenant status to 'inactive' after checking for active leases.
 */
export function useDeleteTenantMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantMutations.delete(),
		...createMutationCallbacks<unknown, string>(queryClient, {
			invalidate: [
				tenantQueries.lists(),
				// Every lease reader prints the tenant's name (see update above).
				leaseQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			removeDetail: (_data, deletedId) => [
				tenantQueries.detail(deletedId).queryKey,
				tenantQueries.withLease(deletedId).queryKey,
			],
			successMessage: "Tenant deleted successfully",
			errorContext: "Delete tenant",
		}),
	});
}

/**
 * Mark a tenant as moved out: one UPDATE saves the status, the move-out date
 * and the reason (with any notes). The tenant stays listed; nothing is deleted.
 */
export function useMarkTenantAsMovedOutMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...tenantMutations.markMovedOut(),
		...createMutationCallbacks<
			TenantWithLeaseInfo | null,
			{ id: string },
			{
				previousDetail: Tenant | undefined;
				previousWithLease: TenantWithLeaseInfo | undefined;
				id: string;
			}
		>(queryClient, {
			invalidate: ({ id }) => [
				tenantQueries.detail(id).queryKey,
				tenantQueries.withLease(id).queryKey,
				tenantQueries.lists(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			errorContext: "Mark tenant as moved out",
			onSuccessExtra: (data) => {
				handleMutationSuccess(
					"Mark tenant as moved out",
					`${data?.name ?? "Tenant"} has been marked as moved out`,
				);
			},
			optimistic: {
				cancel: ({ id }) => [
					tenantQueries.detail(id).queryKey,
					tenantQueries.withLease(id).queryKey,
					tenantQueries.lists(),
				],
				snapshot: (qc, { id }) => ({
					previousDetail: qc.getQueryData<Tenant>(
						tenantQueries.detail(id).queryKey,
					),
					previousWithLease: qc.getQueryData<TenantWithLeaseInfo>(
						tenantQueries.withLease(id).queryKey,
					),
					id,
				}),
				apply: (qc, { id }) => {
					const updateFn = (
						old: TenantWithLeaseInfoWithVersion | undefined,
					) => {
						if (!old) return old;
						return incrementVersion(old, {
							updated_at: new Date().toISOString(),
						} satisfies Partial<TenantWithLeaseInfoWithVersion>);
					};
					qc.setQueryData<TenantWithLeaseInfoWithVersion>(
						tenantQueries.detail(id).queryKey,
						updateFn,
					);
					qc.setQueryData<TenantWithLeaseInfoWithVersion>(
						tenantQueries.withLease(id).queryKey,
						updateFn,
					);
				},
				rollback: (qc, context) => {
					if (context.previousDetail)
						qc.setQueryData(
							tenantQueries.detail(context.id).queryKey,
							context.previousDetail,
						);
					if (context.previousWithLease)
						qc.setQueryData(
							tenantQueries.withLease(context.id).queryKey,
							context.previousWithLease,
						);
				},
			},
		}),
	});
}
