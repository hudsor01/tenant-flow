"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileText, Loader2, Plus } from "lucide-react";
import {
	type Ref,
	useEffect,
	useId,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
} from "#components/ui/empty";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Skeleton } from "#components/ui/skeleton";
import {
	type DocumentEntityType,
	type DocumentRow as DocumentRowData,
	documentMutations,
	documentQueries,
	LIST_DISPLAY_LIMIT,
} from "#hooks/api/query-keys/document-keys";
import { useDocumentCategories } from "#hooks/api/use-document-categories";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import {
	DEFAULT_CATEGORY_LABELS,
	DEFAULT_CATEGORY_SLUGS,
	type DocumentCategory,
} from "#lib/validation/documents";
import { DocumentRow } from "./document-row";
import {
	ACCEPTED_MIME_TYPES,
	isSignedLeaseDocument,
	reportUploadSummary,
	SIGNED_LEASE_LOCKED_NOTE,
	validateFiles,
} from "./documents-section-helpers";
import {
	invalidateEntityDocuments,
	useDocumentUpload,
} from "./use-document-upload";

interface DocumentsSectionProps {
	entityType: DocumentEntityType;
	entityId: string;
	/**
	 * Other records of the same type whose documents belong to this one too: the
	 * other parts of a split receipt. New uploads go to `entityId`.
	 */
	sharedWith?: readonly string[];
	/** The category the upload Select opens on (C-4: "receipt" for expenses). */
	defaultCategory?: DocumentCategory;
	/** The section heading; the count is appended when documents exist. */
	title?: string;
	/**
	 * Render inside a `<section>` with an h3 and no Card chrome (UI-07), for a
	 * host that is already a surface, such as the expense dialog.
	 */
	embedded?: boolean;
	/**
	 * For a control elsewhere on the page that starts an upload here (the
	 * lease header's "Signed on paper" offers the signed copy; dashboard audit
	 * 2026-12-12).
	 */
	ref?: Ref<DocumentsSectionHandle>;
}

/** What a host may do with the section from outside it (`ref`). */
export interface DocumentsSectionHandle {
	/**
	 * Opens the file picker, as the Upload button does. Call it inside the
	 * user's own click handler: a browser opens a picker only with user
	 * activation.
	 */
	openFilePicker: () => void;
}

// Human-readable labels for each entity type. Drives the
// CardDescription copy + upload button aria-labels so they stay
// accurate on lease/tenant/maintenance detail pages (not just property).
const ENTITY_LABELS: Record<DocumentEntityType, string> = {
	property: "property",
	lease: "lease",
	tenant: "tenant",
	maintenance_request: "maintenance request",
	inspection: "inspection",
	expense: "expense",
};

interface SectionCopy {
	description: string;
	emptyText: string;
	emptyButton: string;
	inputLabel: string;
}

// Receipts (S3) get their own copy; every other entity keeps the generic copy.
// Both name the types the upload takes (`ACCEPTED_MIME_TYPES`) and its size
// limit (66.4-22 review cycle 28: "Photos or PDFs" let an owner pick a HEIC
// photo the upload then refused).
function sectionCopy(entityType: DocumentEntityType): SectionCopy {
	if (entityType === "expense") {
		return {
			description:
				"PDF, JPG, PNG or WebP files of the receipt, up to 10 MB each.",
			emptyText: "No receipts attached",
			emptyButton: "Upload a receipt",
			inputLabel: "Upload expense receipts",
		};
	}
	const entityLabel = ENTITY_LABELS[entityType];
	return {
		description: `Attach PDF, JPG, PNG or WebP files you want to keep alongside this ${entityLabel}, up to 10 MB each.`,
		emptyText: "No documents attached",
		emptyButton: "Upload your first document",
		inputLabel: `Upload ${entityLabel} documents`,
	};
}

export function DocumentsSection({
	entityType,
	entityId,
	sharedWith,
	defaultCategory = "other",
	title = "Documents",
	embedded = false,
	ref,
}: DocumentsSectionProps) {
	const queryClient = useQueryClient();
	const headingId = useId();
	const fileInputRef = useRef<HTMLInputElement>(null);
	useImperativeHandle(
		ref,
		() => ({ openFilePicker: () => fileInputRef.current?.click() }),
		[],
	);
	const [openId, setOpenId] = useState<string | null>(null);
	const [deletingIds, setDeletingIds] = useState<Set<string>>(() => new Set());
	// DASH-10: document deletion (DB row + storage blob) is irreversible — gate
	// it behind a confirm dialog like every sibling destructive flow.
	const [pendingDelete, setPendingDelete] = useState<DocumentRowData | null>(
		null,
	);
	// One category per upload batch. Multi-file uploads share the choice;
	// per-file categorization would force a dialog roundtrip we want to
	// avoid. Starts at `defaultCategory` ('other' unless the host passes one,
	// e.g. 'receipt' for expenses) — every owner is seeded with both at
	// signup (Phase 65 migration), and a seeded category cannot be deleted
	// (`_expense_lifecycle_safety.sql`), so this is a valid slug at first
	// render. The effect below re-syncs a slug the loaded set lacks.
	const [category, setCategory] = useState<DocumentCategory>(defaultCategory);
	// Phase 65: Select options come from the per-owner taxonomy. On
	// query error, fall back to the seven seeded defaults so the upload
	// flow keeps working — those slugs are the migration-guaranteed
	// floor of every owner's category set.
	const { categories: ownedCategories, isLoading: categoriesLoading } =
		useDocumentCategories();
	const selectOptions = useMemo(() => {
		// Fall back to the seven seeded defaults whenever the owned set
		// is empty AND we're not still loading. Covers BOTH the explicit
		// error case (network failure, 5xx) AND the empty-success edge
		// case (transient zero-row response, or — once Phase 66 ships —
		// a user mid-deletion who removed every category). The fallback
		// keeps the upload Select usable; the trigger will reject any
		// slug that isn't in the user's actual taxonomy at write time.
		if (!categoriesLoading && ownedCategories.length === 0) {
			return DEFAULT_CATEGORY_SLUGS.map((slug) => ({
				slug,
				label: DEFAULT_CATEGORY_LABELS[slug],
				key: slug,
			}));
		}
		return ownedCategories.map((c) => ({
			slug: c.slug,
			label: c.label,
			key: c.id,
		}));
	}, [ownedCategories, categoriesLoading]);
	// Re-sync `category` if the loaded set doesn't include the current
	// state value. Prevents the form from submitting an orphaned slug
	// (which would 23514 at the trigger boundary).
	useEffect(() => {
		if (selectOptions.length === 0) return;
		if (selectOptions.some((o) => o.slug === category)) return;
		const fallback = selectOptions[0]?.slug;
		if (fallback) setCategory(fallback);
	}, [selectOptions, category]);

	const listQuery = useQuery(
		documentQueries.list({
			entityType,
			entityId,
			...(sharedWith ? { sharedWith } : {}),
		}),
	);
	const { isError, refetch } = listQuery;
	// Keyed by the entity, and the app keeps previous data (keepPreviousData):
	// another entity's documents never stand in while this one's load.
	const isLoading = listQuery.isLoading;
	const listResult = listQuery.data;
	const documents = listResult?.rows;
	const totalCount = listResult?.totalCount ?? 0;

	const { uploadFiles, isUploading } = useDocumentUpload();
	// Delete is single-document so keep onSuccess here.
	const deleteMutation = useMutation({
		...documentMutations.delete(),
		onSuccess: () =>
			invalidateEntityDocuments(queryClient, { entityType, entityId }),
	});

	const handleFilesSelected = async (fileList: FileList | null) => {
		if (!fileList || fileList.length === 0) return;

		const { valid, rejected } = validateFiles(Array.from(fileList));

		const { uploaded, failed } = await uploadFiles({
			entityType,
			entityId,
			files: valid,
			category,
		});
		reportUploadSummary({
			uploaded,
			// The Upgrade toast covers a file over the storage limit.
			failures: failed
				.filter(({ overQuota }) => !overQuota)
				.map(({ file, reason }) => `${file.name}: ${reason}`),
			rejected,
		});

		if (fileInputRef.current) fileInputRef.current.value = "";
	};

	const handleDelete = async (doc: DocumentRowData) => {
		setDeletingIds((prev) => {
			const next = new Set(prev);
			next.add(doc.id);
			return next;
		});
		try {
			await deleteMutation.mutateAsync({
				id: doc.id,
				storagePath: doc.file_path,
			});
			toast.success("Document removed");
		} catch (err) {
			toast.error("Failed to remove document", {
				description: userFacingErrorMessage(err, "Please try again."),
			});
		} finally {
			// Always close the preview dialog and clear the in-flight flag,
			// even on error. Leaving the dialog open on a failed delete shows
			// a stale/broken preview the user can't escape.
			setOpenId(null);
			setDeletingIds((prev) => {
				const next = new Set(prev);
				next.delete(doc.id);
				return next;
			});
		}
	};

	const docCount = documents?.length ?? 0;
	const isTruncated = totalCount > (documents?.length ?? 0);
	const copy = sectionCopy(entityType);
	const countSuffix =
		totalCount > 0
			? isTruncated
				? ` (showing ${docCount} of ${totalCount})`
				: ` (${totalCount})`
			: "";

	const controls = (
		<div className="flex flex-wrap items-center gap-2">
			<Select
				value={category}
				onValueChange={(value) => setCategory(value as DocumentCategory)}
				disabled={isUploading || categoriesLoading}
			>
				<SelectTrigger
					size="sm"
					className="w-45"
					aria-label="Category for next upload"
				>
					<SelectValue
						placeholder={categoriesLoading ? "Loading…" : undefined}
					/>
				</SelectTrigger>
				<SelectContent>
					{selectOptions.map((o) => (
						<SelectItem key={o.key} value={o.slug}>
							{o.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<Button
				size="sm"
				variant="outline"
				onClick={() => fileInputRef.current?.click()}
				disabled={isUploading}
			>
				{isUploading ? (
					<>
						<Loader2 className="size-4 mr-2 animate-spin" />
						Uploading...
					</>
				) : (
					<>
						<Plus className="size-4 mr-2" />
						Upload
					</>
				)}
			</Button>
			<input
				ref={fileInputRef}
				type="file"
				multiple
				accept={ACCEPTED_MIME_TYPES.join(",")}
				onChange={(e) => handleFilesSelected(e.target.files)}
				className="sr-only"
				aria-label={copy.inputLabel}
			/>
		</div>
	);

	const content = isLoading ? (
		<div className="space-y-2">
			{Array.from({ length: 3 }).map((_, i) => (
				<Skeleton key={i} className="h-12 w-full" />
			))}
		</div>
	) : isError && listResult === undefined ? (
		<div className="text-center py-8">
			<AlertTriangle className="size-8 mx-auto mb-2 text-destructive" />
			<p className="mb-3 text-sm text-muted-foreground">
				We couldn't load your documents.
			</p>
			<Button
				size="sm"
				variant="outline"
				onClick={() => {
					void refetch();
				}}
			>
				Try again
			</Button>
		</div>
	) : docCount === 0 ? (
		<Empty className="p-6 md:p-6">
			<EmptyMedia variant="icon">
				<FileText aria-hidden="true" />
			</EmptyMedia>
			<EmptyHeader>
				<EmptyDescription className="mb-0">{copy.emptyText}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					size="sm"
					variant="outline"
					onClick={() => fileInputRef.current?.click()}
					disabled={isUploading}
				>
					<Plus className="size-4 mr-2" />
					{copy.emptyButton}
				</Button>
			</EmptyContent>
		</Empty>
	) : (
		<>
			{isTruncated && (
				<p className="text-xs text-muted-foreground mb-3">
					Showing the {LIST_DISPLAY_LIMIT} most-recent documents.{" "}
					{totalCount - (documents?.length ?? 0)} older documents are not
					displayed. Pagination arrives in a later release.
				</p>
			)}
			<ul className="divide-y divide-border pl-0 mt-0 mb-0 [&>li]:mb-0">
				{documents?.map((doc) => (
					<DocumentRow
						key={doc.id}
						doc={doc}
						isOpen={openId === doc.id}
						onOpenChange={(open) => setOpenId(open ? doc.id : null)}
						{...(isSignedLeaseDocument(doc)
							? { lockedNote: SIGNED_LEASE_LOCKED_NOTE }
							: { onDelete: setPendingDelete })}
						isDeleting={deletingIds.has(doc.id)}
					/>
				))}
			</ul>
		</>
	);

	const confirmDialog = (
		<ConfirmDialog
			open={!!pendingDelete}
			onOpenChange={(open) => {
				if (!open) setPendingDelete(null);
			}}
			title={`Remove document "${
				pendingDelete?.title ?? pendingDelete?.file_path ?? "this document"
			}"?`}
			description={
				sharedWith
					? "This permanently deletes the file from every part of the split receipt. This can't be undone."
					: "This permanently deletes the document and its stored file. This can't be undone."
			}
			confirmText="Remove"
			loading={deleteMutation.isPending}
			onConfirm={() => {
				const doc = pendingDelete;
				setPendingDelete(null);
				if (doc) void handleDelete(doc);
			}}
		/>
	);

	if (embedded) {
		return (
			<section aria-labelledby={headingId} className="space-y-3">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 id={headingId} className="text-base font-medium">
							{title}
							{countSuffix}
						</h3>
						<p className="mb-0 text-sm text-muted-foreground">
							{copy.description}
						</p>
					</div>
					{controls}
				</div>
				{content}
				{confirmDialog}
			</section>
		);
	}

	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-start justify-between space-y-0 gap-3">
				<div>
					<CardTitle>
						{title}
						{countSuffix}
					</CardTitle>
					<CardDescription>{copy.description}</CardDescription>
				</div>
				{controls}
			</CardHeader>
			<CardContent>{content}</CardContent>
			{confirmDialog}
		</Card>
	);
}
