"use client";

/**
 * Uploads a batch of files to one record: the storage-quota notice, the
 * per-file uploads, and one refresh of the documents' readers. Shared by
 * DocumentsSection and the expense form's Receipts picker (fix list P3 UX-11);
 * each caller reports the outcome its own way.
 */

import {
	type QueryClient,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import {
	type DocumentEntityType,
	documentMutations,
	documentQueries,
} from "#hooks/api/query-keys/document-keys";
import { documentSearchQueries } from "#hooks/api/query-keys/document-search-keys";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { usageQueries } from "#hooks/api/query-keys/usage-keys";
import {
	handleMutationError,
	showStorageQuotaUpgradeToast,
	userFacingErrorMessage,
} from "#lib/mutation-error-handler";
import {
	isStoragePlanLimitError,
	wouldExceedStorageQuota,
} from "#lib/storage-plan-limit";
import type { DocumentCategory } from "#lib/validation/documents";

interface DocumentEntity {
	entityType: DocumentEntityType;
	entityId: string;
}

/** A file that didn't upload, and why, in words for the owner. */
export interface FailedUpload {
	file: File;
	reason: string;
	/** The plan's storage limit refused it; the Upgrade toast already says so. */
	overQuota: boolean;
}

/** Refreshes every reader of an entity's documents after an upload or delete. */
export function invalidateEntityDocuments(
	queryClient: QueryClient,
	entity: DocumentEntity,
) {
	queryClient.invalidateQueries({
		// A split receipt shows on each of its expenses, so every expense's list
		// may hold the file.
		queryKey:
			entity.entityType === "expense"
				? [...documentQueries.lists(), entity.entityType]
				: documentQueries.list(entity).queryKey,
	});
	// D-11. The /documents landing's "Recently added" preview and the vault
	// both read the ["documents","search",…] entry, and the entity-scoped
	// ["documents","list",…] key above cannot prefix-match it. Without this
	// line an upload or a delete leaves the preview showing pre-upload rows
	// for LIST_STALE_TIME_MS — 45 minutes — while a panel labelled
	// "Recently added" makes a claim that is simply false.
	//
	// The NARROW key is deliberate: `documentQueries.all()` (the broad
	// ["documents"] prefix the categories-settings precedent uses) would both
	// duplicate the line above and invalidate every OTHER entity's document
	// list, which an upload to this property does not affect.
	//
	// Costs nothing: `refetchType` defaults to 'active', and neither the vault
	// nor the landing is mounted where these uploads live, so this marks the
	// entry stale with zero network.
	queryClient.invalidateQueries({ queryKey: documentSearchQueries.all() });
	queryClient.invalidateQueries({ queryKey: ownerDashboardKeys.all });
}

export function useDocumentUpload() {
	const queryClient = useQueryClient();
	// No onSuccess here — a multi-file upload loop would otherwise fire one
	// full list + dashboard refetch PER file. Invalidation happens once after
	// the whole batch.
	const uploadMutation = useMutation(documentMutations.upload());

	/** Never rejects: a file that fails is in `failed`, and the rest go on. */
	const uploadFiles = async ({
		files,
		category,
		...entity
	}: DocumentEntity & {
		files: readonly File[];
		category: DocumentCategory;
	}): Promise<{ uploaded: number; failed: FailedUpload[] }> => {
		// PROACTIVE pre-check (the PRIMARY UX): surface the Upgrade prompt BEFORE
		// uploading when this batch would push the owner at/over a finite quota.
		// NON-destructive — never aborts (D-04: grandfathered / Max / flag-off
		// owners must still upload; the DB trigger is authoritative). A usage-read
		// failure must never block the upload either.
		try {
			const usage = await queryClient.query({
				...usageQueries.storage(),
				staleTime: "static",
			});
			const totalIncomingBytes = files.reduce((sum, f) => sum + f.size, 0);
			if (wouldExceedStorageQuota(usage, totalIncomingBytes)) {
				showStorageQuotaUpgradeToast();
			}
		} catch {
			/* pre-check is a non-authoritative UX nicety; ignore read failures */
		}

		let uploaded = 0;
		const failed: FailedUpload[] = [];
		for (const file of files) {
			try {
				await uploadMutation.mutateAsync({
					...entity,
					file,
					// Browser-reported MIME. The documents row stores it in
					// `mime_type`; `document_type` is a categorical column
					// (defaults to 'other' for owner-uploaded files).
					mimeType: file.type,
					category,
				});
				uploaded++;
			} catch (err) {
				// A storage-quota rejection routes to the shared Upgrade toast
				// (deduped with the pre-check via STORAGE_QUOTA_TOAST_ID).
				const overQuota = isStoragePlanLimitError(err);
				if (overQuota) handleMutationError(err, "Upload document");
				failed.push({
					file,
					overQuota,
					reason: overQuota
						? "This file would go over your plan's storage limit."
						: userFacingErrorMessage(err, "Upload failed"),
				});
			}
		}

		// Single invalidation after the whole batch (not once per file).
		if (uploaded > 0) {
			invalidateEntityDocuments(queryClient, entity);
			// A successful upload changes the owner's storage SUM — refresh the
			// Settings usage bar (Plan 05) so it reflects the new bytes.
			queryClient.invalidateQueries({
				queryKey: usageQueries.storage().queryKey,
			});
		}
		return { uploaded, failed };
	};

	return { uploadFiles, isUploading: uploadMutation.isPending };
}
