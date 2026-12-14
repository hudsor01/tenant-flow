"use client";

import { useQuery } from "@tanstack/react-query";
import {
	AlertTriangle,
	Download,
	FolderArchive,
	Loader2,
	Search,
} from "lucide-react";
import {
	parseAsArrayOf,
	parseAsInteger,
	parseAsString,
	useQueryState,
} from "nuqs";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DateRangePicker } from "#components/shared/date-range-picker";
import { MultiSelectChips } from "#components/shared/multi-select-chips";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Skeleton } from "#components/ui/skeleton";
import {
	DOCUMENT_ENTITY_TYPES,
	type DocumentEntityType,
	type DocumentRow as DocumentRowData,
} from "#hooks/api/query-keys/document-keys";
import {
	documentSearchQueries,
	expandDateBoundary,
	SEARCH_PAGE_SIZE,
} from "#hooks/api/query-keys/document-search-keys";
import { useDocumentCategories } from "#hooks/api/use-document-categories";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { handleMutationError } from "#lib/mutation-error-handler";
import { downloadBlob } from "#lib/reports/download-blob";
import { createClient } from "#lib/supabase/client";
import { ApiErrorCode, createApiErrorFromResponse } from "#lib/utils/api-error";
import { type DocumentCategory } from "#lib/validation/documents";
import { DocumentRow } from "./document-row";

// Phase 64: hard cap on bulk-download. Mirrors MAX_DOCS_PER_REQUEST in
// the download-documents-zip Edge Function — keep them in lockstep.
const BULK_DOWNLOAD_MAX = 500;

const ENTITY_TYPE_LABELS: Record<DocumentEntityType, string> = {
	property: "Property",
	lease: "Lease",
	tenant: "Tenant",
	maintenance_request: "Maintenance request",
	inspection: "Inspection",
	expense: "Expense",
};

/**
 * The bulk download's file name, dated on the owner's local day (66.3.1): a
 * UTC date read a day ahead after 18:00 CST.
 */
export function documentsZipFilename(now: Date = new Date()): string {
	return `tenantflow-documents-${formatLocalYmd(now)}.zip`;
}

const ANY_ENTITY = "__any__";

// Sentinel must not collide with any real taxonomy value, otherwise a
// URL like `?entity=__any__` would silently render as "All types"
// instead of a literal entity. Module-load assert so adding a new entity
// that happens to be `__any__` fails the import in dev rather than
// producing a confusing UX in prod.
if ((DOCUMENT_ENTITY_TYPES as readonly string[]).includes(ANY_ENTITY)) {
	throw new Error(
		"ANY_ENTITY sentinel collides with a real DOCUMENT_ENTITY_TYPES value",
	);
}

// Phase 65: category filter options now come from the per-owner
// `document_categories` table via `useDocumentCategories`. The static
// CATEGORY_OPTIONS constant is gone — see the in-component
// `categoryOptions` derived from the hook's data.

export function DocumentsVaultClient() {
	// URL-synced filters via nuqs so a shared link reproduces the search.
	// Filter dimensions (q/entity/categories/from/to) use history: 'replace'
	// so refining a search doesn't pollute the back-stack — pressing Back
	// from the vault should leave the page, not walk through every filter
	// tweak. Page navigation IS a meaningful event and stays push.
	const FILTER_HISTORY = { history: "replace" as const };
	const [queryParam, setQueryParam] = useQueryState(
		"q",
		parseAsString.withDefault("").withOptions(FILTER_HISTORY),
	);
	const [entityParam, setEntityParam] = useQueryState(
		"entity",
		parseAsString.withDefault(ANY_ENTITY).withOptions(FILTER_HISTORY),
	);
	// Phase 63: multi-select. Default empty array → "no filter".
	const [categoriesParam, setCategoriesParam] = useQueryState(
		"categories",
		parseAsArrayOf(parseAsString, ",")
			.withDefault([])
			.withOptions(FILTER_HISTORY),
	);
	// Phase 63: ISO date strings (`YYYY-MM-DD` form).
	const [fromParam, setFromParam] = useQueryState(
		"from",
		parseAsString.withDefault("").withOptions(FILTER_HISTORY),
	);
	const [toParam, setToParam] = useQueryState(
		"to",
		parseAsString.withDefault("").withOptions(FILTER_HISTORY),
	);
	const [pageParam, setPageParam] = useQueryState(
		"page",
		parseAsInteger.withDefault(0),
	);

	// Local input mirrors the URL search param but debounces before
	// committing — we don't want a query-fire on every keystroke.
	const [searchInput, setSearchInput] = useState(queryParam);

	// Sync searchInput when queryParam changes externally (browser back,
	// shared link landing). Without this, the debounce useEffect below
	// would clobber the external change and push the stale local value
	// back into the URL. The debounce's `searchInput !== queryParam`
	// guard short-circuits when both are equal, so there's no loop.
	useEffect(() => {
		setSearchInput(queryParam);
	}, [queryParam]);

	useEffect(() => {
		const id = window.setTimeout(() => {
			if (searchInput !== queryParam) {
				void setQueryParam(searchInput || null);
				// Reset to page 0 when the query changes — current page may
				// be out of bounds for the new result set.
				void setPageParam(null);
			}
		}, 300);
		return () => window.clearTimeout(id);
	}, [searchInput, queryParam, setQueryParam, setPageParam]);

	// Validate the URL-supplied entity filter against the known set so a
	// bookmarked or attacker-tampered `?entity=banana` degrades to "All
	// types" instead of being passed unchecked into the RPC. Memoise so
	// the queryKey stays stable.
	const entityType = useMemo<DocumentEntityType | undefined>(() => {
		if (entityParam === ANY_ENTITY) return undefined;
		return (DOCUMENT_ENTITY_TYPES as readonly string[]).includes(entityParam)
			? (entityParam as DocumentEntityType)
			: undefined;
	}, [entityParam]);

	// Phase 63: multi-select category. Drop unknown values from the URL
	// array (partial reject — `?categories=lease,banana` keeps `lease`,
	// drops `banana`) so a single bad value can't void the user's whole
	// selection.
	//
	// Memoise on a content-derived key (M-5): nuqs' useQueryState returns
	// a fresh array reference every render even when content is identical,
	// so `useMemo([categoriesParam])` would re-run the filter on every
	// render. Joining the array gives a stable string identity — same
	// content, same key, no wasted work.
	const { categories: ownedCategories, isLoading: categoriesLoading } =
		useDocumentCategories();
	const categoryOptions = useMemo(
		() =>
			ownedCategories.map((c) => ({
				value: c.slug,
				label: c.label,
			})),
		[ownedCategories],
	);
	const ownedSlugSet = useMemo(
		() => new Set(ownedCategories.map((c) => c.slug)),
		[ownedCategories],
	);
	const ownedSlugKey = Array.from(ownedSlugSet).sort().join(",");
	const categoriesKey = categoriesParam.join(",");
	const categories = useMemo<DocumentCategory[]>(() => {
		// Don't scrub URL slugs while categories are still loading — we'd
		// false-reject every value and clear the user's filter on first
		// render. Treat empty owned-set as "pass through" until the hook
		// settles.
		if (ownedSlugKey.length === 0) {
			return categoriesKey.split(",").filter(Boolean) as DocumentCategory[];
		}
		const requested = new Set(categoriesKey.split(",").filter(Boolean));
		return Array.from(requested).filter((c) => ownedSlugSet.has(c));
	}, [categoriesKey, ownedSlugSet, ownedSlugKey]);

	// Phase 63: date-range. Parse the URL YYYY-MM-DD into a local-zone
	// Date for the picker. The factory expands these to local-zone
	// start/end-of-day ISO timestamps when calling the RPC.
	const fromDate = useMemo(() => parseLocalYmd(fromParam), [fromParam]);
	const toDate = useMemo(() => parseLocalYmd(toParam), [toParam]);

	// When the URL value is rejected by a guard, scrub it from the URL
	// so the address bar matches what the UI is actually filtering by.
	// Single effect for all four filters so adding a fifth stays a
	// one-line change.
	const entityRejected = entityParam !== ANY_ENTITY && entityType === undefined;
	const categoriesNeedScrub =
		categoriesParam.length > 0 && categories.length !== categoriesParam.length;
	const fromRejected = fromParam !== "" && fromDate === undefined;
	const toRejected = toParam !== "" && toDate === undefined;
	useEffect(() => {
		if (entityRejected) void setEntityParam(null);
		if (categoriesNeedScrub) {
			void setCategoriesParam(categories.length > 0 ? categories : null);
		}
		if (fromRejected) void setFromParam(null);
		if (toRejected) void setToParam(null);
	}, [
		entityRejected,
		categoriesNeedScrub,
		categories,
		fromRejected,
		toRejected,
		setEntityParam,
		setCategoriesParam,
		setFromParam,
		setToParam,
	]);

	// `isPending`, NOT `isLoading`, drives the skeleton branch below.
	// `isLoading === isPending && isFetching`, so an offline (`fetchStatus:
	// "paused"`) or cache-restoring (`fetchStatus: "idle"`) query reports
	// `isLoading: false` with `data: undefined` and falls through to the
	// "No documents uploaded yet" branch. `isLoading` is still correct at the
	// background-refresh indicator, where `isFetching && !isLoading` is exactly
	// "refetching over data we already have". The recent-documents panel on
	// /documents branches identically — same cache entry, so same answer (SC-3).
	const { data, isPending, isLoading, isFetching, isError, refetch } = useQuery(
		documentSearchQueries.list({
			...(queryParam ? { query: queryParam } : {}),
			...(entityType ? { entityType } : {}),
			...(categories.length > 0 ? { categories } : {}),
			...(fromParam ? { from: fromParam } : {}),
			...(toParam ? { to: toParam } : {}),
			page: pageParam,
		}),
	);

	const totalCount = data?.totalCount ?? 0;
	const pageStart = pageParam * SEARCH_PAGE_SIZE;
	const pageEnd = pageStart + (data?.rows.length ?? 0);
	const hasNextPage = pageEnd < totalCount;
	const hasPrevPage = pageParam > 0;
	// Defer the "Showing X-Y" header during pagination refetches so the
	// stale page-0 row count doesn't display "Showing 51-100 of 51"
	// momentarily after clicking Next.
	const showRangeHeader = totalCount > 0 && !isFetching;

	// Phase 64: bulk-download-as-zip. POSTs the current filter set to
	// the download-documents-zip Edge Function which re-runs
	// search_documents server-side under the caller's JWT (RLS-scoped
	// to their own docs) and streams a zip back. Disabled when the
	// match exceeds the per-request cap or no docs match.
	const [isDownloading, setIsDownloading] = useState(false);
	// Mutable ref companion to `isDownloading` — the React state value is
	// captured in the click-handler closure at render time, so a fast
	// double-click that fires before React commits the next render would
	// see `isDownloading === false` in BOTH closures and bypass the
	// state-based guard. A ref updates synchronously and reads the same
	// value across closures, closing that gap.
	const downloadInFlightRef = useRef(false);
	const canDownload =
		totalCount > 0 && totalCount <= BULK_DOWNLOAD_MAX && !isDownloading;
	async function handleBulkDownload() {
		if (downloadInFlightRef.current) return;
		downloadInFlightRef.current = true;
		setIsDownloading(true);
		try {
			const supabase = createClient();
			const { data: sessionData } = await supabase.auth.getSession();
			const token = sessionData.session?.access_token;
			if (!token) {
				toast.error("Sign in to download documents.");
				return;
			}
			const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
			const res = await fetch(
				`${baseUrl}/functions/v1/download-documents-zip`,
				{
					method: "POST",
					headers: {
						Authorization: `Bearer ${token}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						query: queryParam || null,
						entityType: entityType ?? null,
						categories: categories.length > 0 ? categories : null,
						// Mirror documentSearchQueries.list expansion so the
						// bulk-download path queries the SAME row set the user
						// just saw counted in the UI. Expansion runs in the
						// browser's local zone (the only place we know the
						// user's timezone) and the Edge Function passes the
						// resulting ISO timestamps through to the RPC unchanged.
						from: expandDateBoundary(fromParam || undefined, false),
						to: expandDateBoundary(toParam || undefined, true),
					}),
				},
			);
			if (!res.ok) {
				// The function's own copy (a 4xx explains itself; anything
				// unexpected is "An error occurred"); with none, a status's own
				// copy (400, 401, 404, 429, 500, 503, as createApiErrorFromResponse
				// maps them) or else the download copy -- never the status line.
				const body = (await res.json().catch(() => ({}))) as {
					error?: unknown;
				};
				throw typeof body.error === "string" && body.error !== ""
					? new Error(body.error)
					: createApiErrorFromResponse(
							res,
							ApiErrorCode.DOCUMENTS_DOWNLOAD_FAILED,
						);
			}
			// NOTE: res.blob() buffers the entire zip in memory before
			// triggering the download. The Edge Function streams server-
			// side, but the browser tab still allocates the whole archive
			// here. Acceptable for typical archive sizes; defer streaming
			// directly to disk (e.g. via Service Worker + StreamSaver) to
			// v2.7 if power-user feedback warrants it.
			if (totalCount > 100) {
				console.warn(
					`bulk download buffering ${totalCount} documents in memory; large archives may strain low-spec browsers`,
				);
			}
			downloadBlob(await res.blob(), documentsZipFilename());
		} catch (err) {
			handleMutationError(err, "Download documents");
		} finally {
			downloadInFlightRef.current = false;
			setIsDownloading(false);
		}
	}

	// Out-of-bounds page recovery (cycle-2 L1). If the user lands on a
	// `?page=N` whose offset is beyond `totalCount` (bookmarked link from
	// a since-shrunk portfolio, or hand-edited URL), the empty-rows
	// branch fires with the misleading "No documents uploaded yet"
	// copy and no recovery affordance. Auto-reset to page 0 when we
	// detect the mismatch — only AFTER the query has settled (data &&
	// !isFetching) so we don't reset during a transient fetch.
	const isOutOfBounds =
		!isFetching &&
		!!data &&
		data.rows.length === 0 &&
		totalCount > 0 &&
		pageParam > 0;
	useEffect(() => {
		if (isOutOfBounds) void setPageParam(null);
	}, [isOutOfBounds, setPageParam]);

	return (
		<div className="container mx-auto space-y-6 py-6">
			<div className="flex items-center gap-3">
				<FolderArchive className="size-8 text-primary" />
				<div>
					<h1 className="typography-h2">Document Vault</h1>
					<p className="mb-0 text-muted-foreground">
						Every PDF or image attached to your portfolio, in one place.
					</p>
				</div>
			</div>

			<Card>
				<CardHeader>
					<CardTitle className="text-base">Search & filter</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_160px_180px_220px]">
						<div className="relative">
							<Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
							<Input
								type="search"
								placeholder="Search by title or description..."
								className="pl-9"
								value={searchInput}
								onChange={(e) => setSearchInput(e.target.value)}
								aria-label="Search documents"
							/>
						</div>
						<Select
							value={entityParam}
							onValueChange={(value) => {
								void setEntityParam(value === ANY_ENTITY ? null : value);
								void setPageParam(null);
							}}
						>
							<SelectTrigger aria-label="Filter by entity type">
								<SelectValue placeholder="All types" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={ANY_ENTITY}>All types</SelectItem>
								{DOCUMENT_ENTITY_TYPES.map((type) => (
									<SelectItem key={type} value={type}>
										{ENTITY_TYPE_LABELS[type]}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<MultiSelectChips<DocumentCategory>
							options={categoryOptions}
							value={categories}
							onChange={(next) => {
								void setCategoriesParam(next.length > 0 ? next : null);
								void setPageParam(null);
							}}
							placeholder={categoriesLoading ? "Loading…" : "All categories"}
							aria-label="Filter by category"
							disabled={categoriesLoading}
						/>
						<DateRangePicker
							value={{ from: fromDate, to: toDate }}
							onChange={(range) => {
								void setFromParam(
									range.from ? formatLocalYmd(range.from) : null,
								);
								void setToParam(range.to ? formatLocalYmd(range.to) : null);
								void setPageParam(null);
							}}
							placeholder="Any date"
							aria-label="Filter by date range"
						/>
					</div>
				</CardContent>
			</Card>

			<Card aria-busy={isFetching}>
				<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
					<CardTitle className="text-base flex items-center gap-2">
						{totalCount > 0
							? `${totalCount} document${totalCount === 1 ? "" : "s"}`
							: "Results"}
						{isFetching && !isLoading && (
							<Loader2
								className="size-4 animate-spin text-muted-foreground"
								aria-hidden="true"
							/>
						)}
					</CardTitle>
					<div className="flex flex-wrap items-center gap-3">
						{showRangeHeader && (
							<p className="mb-0 text-xs text-muted-foreground">
								Showing {pageStart + 1}-{pageEnd} of {totalCount}
							</p>
						)}
						{totalCount > 0 && (
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									void handleBulkDownload();
								}}
								disabled={!canDownload}
								title={
									totalCount > BULK_DOWNLOAD_MAX
										? `Bulk download is capped at ${BULK_DOWNLOAD_MAX} documents — narrow the filter.`
										: undefined
								}
							>
								{isDownloading ? (
									<>
										<Loader2
											className="size-4 mr-2 animate-spin"
											aria-hidden="true"
										/>
										Preparing zip...
									</>
								) : (
									<>
										<Download className="size-4 mr-2" aria-hidden="true" />
										Download all ({totalCount})
									</>
								)}
							</Button>
						)}
					</div>
				</CardHeader>
				<CardContent>
					{isPending ? (
						<div className="space-y-2">
							{Array.from({ length: 5 }).map((_, i) => (
								<Skeleton key={i} className="h-12 w-full" />
							))}
						</div>
					) : isError ? (
						<Empty>
							<EmptyMedia className="bg-destructive/10 text-destructive size-16 rounded-sm mb-6 [&_svg]:size-8">
								<AlertTriangle />
							</EmptyMedia>
							<EmptyHeader>
								<EmptyTitle>We couldn't load your documents.</EmptyTitle>
							</EmptyHeader>
							<EmptyContent>
								<Button
									size="sm"
									variant="outline"
									onClick={() => {
										void refetch();
									}}
								>
									Try again
								</Button>
							</EmptyContent>
						</Empty>
					) : !data || data.rows.length === 0 ? (
						<Empty>
							<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
								<FolderArchive />
							</EmptyMedia>
							<EmptyHeader>
								<EmptyTitle>
									{queryParam ||
									entityType ||
									categories.length > 0 ||
									fromParam ||
									toParam
										? "No documents match your search."
										: "No documents uploaded yet."}
								</EmptyTitle>
								<EmptyDescription className="mb-0">
									{queryParam ||
									entityType ||
									categories.length > 0 ||
									fromParam ||
									toParam
										? "Try a different keyword or filter."
										: "Open a property, lease, tenant, maintenance request, or inspection to upload your first document, or attach a receipt when you add or edit an expense."}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<>
							<ul className="divide-y divide-border pl-0 mt-0 mb-0 [&>li]:mb-0">
								{data.rows.map((doc) => (
									<DocumentVaultRow key={doc.id} doc={doc} />
								))}
							</ul>
							{(hasPrevPage || hasNextPage) && (
								<div className="flex items-center justify-between pt-4 mt-2 border-t border-border">
									<Button
										size="sm"
										variant="outline"
										disabled={!hasPrevPage}
										onClick={() => {
											void setPageParam(pageParam - 1);
										}}
									>
										Previous
									</Button>
									<span className="text-xs text-muted-foreground">
										Page {pageParam + 1} of{" "}
										{Math.ceil(totalCount / SEARCH_PAGE_SIZE)}
									</span>
									<Button
										size="sm"
										variant="outline"
										disabled={!hasNextPage}
										onClick={() => {
											void setPageParam(pageParam + 1);
										}}
									>
										Next
									</Button>
								</div>
							)}
						</>
					)}
				</CardContent>
			</Card>
		</div>
	);
}

// Vault rows reuse the per-entity DocumentRow but omit `onDelete` —
// the vault is a read view; deletion happens on the entity detail
// page so list-cache invalidation stays scoped to that entity.
function DocumentVaultRow({ doc }: { doc: DocumentRowData }) {
	const [isOpen, setIsOpen] = useState(false);
	return <DocumentRow doc={doc} isOpen={isOpen} onOpenChange={setIsOpen} />;
}
