import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mutationKeys } from "#hooks/api/mutation-keys";
import {
	DOCUMENT_ENTITY_TYPES,
	type DocumentEntityType,
	documentQueries,
} from "#hooks/api/query-keys/document-keys";
import { documentSearchQueries } from "#hooks/api/query-keys/document-search-keys";
import { escapeRegExp } from "#test/utils/regexp-source";
import { DocumentsSection } from "../documents-section";

const mockUseQuery = vi.fn();
const mockUploadMutate = vi.fn();
const mockDeleteMutate = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastWarning = vi.fn();

// Phase 65: mock the per-owner taxonomy hook with the seven seeded
// defaults so existing assertions on category-related rendering keep
// matching pre-65 behaviour.
const mockUseDocumentCategories = vi.fn();

vi.mock("#hooks/api/use-document-categories", () => ({
	useDocumentCategories: () => mockUseDocumentCategories(),
}));

// Shape used by useMutation mock — lets individual tests override
// `isPending` to exercise the uploading-state branch.
let uploadPending = false;

/**
 * The delete mutation reaches `invalidateListAndDashboard` through
 * `onSuccess`, but the `useMutation` mock below returns a hand-built object and
 * has always dropped `opts.onSuccess` on the floor — so no test ever exercised
 * that path. Capturing it is additive: the mock still returns exactly what it
 * returned before, and all pre-existing tests are unaffected.
 */
let capturedDeleteOnSuccess: (() => void) | undefined;

function mutationKeyMatches(
	actual: readonly unknown[] | undefined,
	expected: readonly unknown[],
): boolean {
	if (!actual) return false;
	if (actual.length !== expected.length) return false;
	return actual.every((v, i) => v === expected[i]);
}

vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
		"@tanstack/react-query",
	);
	return {
		...actual,
		useQuery: () => mockUseQuery(),
		useMutation: (opts: { mutationFn?: unknown }) => {
			const optsRecord = opts as { mutationKey?: readonly unknown[] };
			const isUpload = mutationKeyMatches(
				optsRecord.mutationKey,
				mutationKeys.documents.upload,
			);
			if (!isUpload) {
				capturedDeleteOnSuccess = (opts as { onSuccess?: () => void })
					.onSuccess;
			}
			return {
				mutate: vi.fn(),
				mutateAsync: isUpload ? mockUploadMutate : mockDeleteMutate,
				isPending: isUpload ? uploadPending : false,
				isError: false,
				isSuccess: false,
			};
		},
	};
});

vi.mock("sonner", () => ({
	toast: {
		success: (...args: unknown[]) => mockToastSuccess(...args),
		error: (...args: unknown[]) => mockToastError(...args),
		warning: (...args: unknown[]) => mockToastWarning(...args),
	},
}));

const ENTITY_ID = "00000000-0000-0000-0000-000000000001";

function renderSection(
	entityType: DocumentEntityType = "property",
	props: Omit<
		ComponentProps<typeof DocumentsSection>,
		"entityType" | "entityId"
	> = {},
): ReturnType<typeof render> {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	const ui: ReactElement = (
		<QueryClientProvider client={queryClient}>
			<DocumentsSection
				entityType={entityType}
				entityId={ENTITY_ID}
				{...props}
			/>
		</QueryClientProvider>
	);
	return render(ui);
}

function emptyList() {
	return {
		data: { rows: [], totalCount: 0 },
		isLoading: false,
		isError: false,
	};
}

function list(rows: unknown[], totalCount = rows.length) {
	return {
		data: { rows, totalCount },
		isLoading: false,
		isError: false,
	};
}

const SEVEN_DEFAULTS = [
	{
		id: "cat-1",
		slug: "lease",
		label: "Lease",
		sort_order: 10,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-2",
		slug: "receipt",
		label: "Receipt",
		sort_order: 20,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-3",
		slug: "tax_return",
		label: "Tax return",
		sort_order: 30,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-4",
		slug: "inspection_report",
		label: "Inspection report",
		sort_order: 40,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-5",
		slug: "maintenance_invoice",
		label: "Maintenance invoice",
		sort_order: 50,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-6",
		slug: "insurance",
		label: "Insurance",
		sort_order: 60,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-7",
		slug: "other",
		label: "Other",
		sort_order: 70,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
];

describe("DocumentsSection", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		uploadPending = false;
		capturedDeleteOnSuccess = undefined;
		mockUseDocumentCategories.mockReturnValue({
			categories: SEVEN_DEFAULTS,
			isLoading: false,
			isError: false,
		});
	});

	it("hides empty-state CTA while the documents query is in flight", () => {
		mockUseQuery.mockReturnValue({
			data: undefined,
			isLoading: true,
			isError: false,
		});
		renderSection();
		expect(
			screen.queryByText(/no documents attached/i),
		).not.toBeInTheDocument();
	});

	it("renders empty state with upload CTA when no documents exist", () => {
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();
		expect(screen.getByText(/no documents attached/i)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /upload your first document/i }),
		).toBeInTheDocument();
	});

	it("renders document rows with title fallback when title is null", () => {
		mockUseQuery.mockReturnValue(
			list([
				{
					id: "doc-1",
					entity_type: "property",
					entity_id: "property-1",
					document_type: "other",
					mime_type: "application/pdf",
					file_path: "property/property-1/123-lease.pdf",
					storage_url: "property/property-1/123-lease.pdf",
					file_size: 524288,
					title: null,
					tags: null,
					description: null,
					owner_user_id: "owner-1",
					created_at: "2026-04-15T00:00:00Z",
					signed_url: "https://example.com/signed/lease.pdf",
				},
			]),
		);
		renderSection();
		expect(
			screen.getByText("property/property-1/123-lease.pdf"),
		).toBeInTheDocument();
		expect(screen.getByText(/Documents \(1\)/)).toBeInTheDocument();
	});

	it('shows "showing X of Y" when the list is truncated at the display cap', () => {
		mockUseQuery.mockReturnValue(
			list(
				[
					{
						id: "doc-1",
						entity_type: "property",
						entity_id: "property-1",
						document_type: "other",
						mime_type: "application/pdf",
						file_path: "a.pdf",
						storage_url: "a.pdf",
						file_size: 1,
						title: "A",
						tags: null,
						description: null,
						owner_user_id: "o",
						created_at: "2026-04-15T00:00:00Z",
						signed_url: null,
					},
				],
				150,
			),
		);
		renderSection();
		expect(screen.getByText(/showing 1 of 150/i)).toBeInTheDocument();
	});

	it("skips uploads with unsupported MIME type and toasts the rejection", async () => {
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();

		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const badFile = new File(["fake exe content"], "malware.exe", {
			type: "application/x-msdownload",
		});
		fireEvent.change(input, { target: { files: [badFile] } });

		await waitFor(() => {
			expect(mockToastError).toHaveBeenCalled();
		});
		expect(mockUploadMutate).not.toHaveBeenCalled();
	});

	it("skips uploads exceeding the 10 MB cap", async () => {
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();

		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const tooLarge = new File([new Uint8Array(11 * 1024 * 1024)], "huge.pdf", {
			type: "application/pdf",
		});
		fireEvent.change(input, { target: { files: [tooLarge] } });

		await waitFor(() => {
			expect(mockToastError).toHaveBeenCalledWith(
				expect.stringMatching(/skipped 1 file/i),
				expect.objectContaining({
					description: expect.stringMatching(/exceeds 10 MB/i),
				}),
			);
		});
		expect(mockUploadMutate).not.toHaveBeenCalled();
	});

	it('shows the "Uploading..." label and disables the button while the upload mutation is pending', () => {
		uploadPending = true;
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();
		const uploadingButton = screen.getByRole("button", { name: /uploading/i });
		expect(uploadingButton).toBeDisabled();
	});

	it("accepts image/jpg MIME (iOS Safari quirk) in addition to image/jpeg", async () => {
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();
		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const iosPhoto = new File([new Uint8Array(1024)], "photo.jpg", {
			type: "image/jpg",
		});
		fireEvent.change(input, { target: { files: [iosPhoto] } });
		await waitFor(() => {
			expect(mockUploadMutate).toHaveBeenCalled();
		});
		// No rejection toast.
		expect(mockToastError).not.toHaveBeenCalled();
	});

	it("renders the category Select for the next upload (Phase 61)", () => {
		mockUseQuery.mockReturnValue(emptyList());
		renderSection();
		expect(
			screen.getByLabelText(/category for next upload/i),
		).toBeInTheDocument();
	});

	it('passes the default category "other" through to the upload mutation (Phase 61)', async () => {
		mockUseQuery.mockReturnValue(emptyList());
		mockUploadMutate.mockResolvedValue({});
		renderSection();

		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["fake pdf"], "lease.pdf", {
			type: "application/pdf",
		});
		fireEvent.change(input, { target: { files: [file] } });

		await waitFor(() => {
			expect(mockUploadMutate).toHaveBeenCalledTimes(1);
		});
		// Stricter matcher — pin the full payload shape so a regression
		// that drops `mimeType` or swaps `entityType` while adding
		// `category` is caught.
		expect(mockUploadMutate).toHaveBeenCalledWith(
			expect.objectContaining({
				category: "other",
				mimeType: "application/pdf",
				entityType: "property",
				entityId: "00000000-0000-0000-0000-000000000001",
			}),
		);
	});

	it("passes a non-default category through after the user selects it (cycle-1 P2-1)", async () => {
		const user = userEvent.setup();
		mockUseQuery.mockReturnValue(emptyList());
		mockUploadMutate.mockResolvedValue({});
		renderSection();

		// Open the Radix Select via its trigger and pick "Lease".
		const trigger = screen.getByLabelText(/category for next upload/i);
		await user.click(trigger);
		const leaseOption = await screen.findByRole("option", { name: /^lease$/i });
		await user.click(leaseOption);

		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["fake pdf"], "addendum.pdf", {
			type: "application/pdf",
		});
		fireEvent.change(input, { target: { files: [file] } });

		await waitFor(() => {
			expect(mockUploadMutate).toHaveBeenCalledTimes(1);
		});
		expect(mockUploadMutate).toHaveBeenCalledWith(
			expect.objectContaining({ category: "lease" }),
		);
	});

	// Phase 65 cycle-3 I-1: error fallback + state re-sync.
	it("falls back to seven default categories when useDocumentCategories has no rows", async () => {
		// Empty owned set + not loading → fallback to DEFAULT_CATEGORY_LABELS.
		// Covers both isError:true and isError:false-with-zero-rows (M-3).
		mockUseDocumentCategories.mockReturnValue({
			categories: [],
			isLoading: false,
			isError: true,
		});
		mockUseQuery.mockReturnValue(emptyList());
		mockUploadMutate.mockResolvedValue({});
		const user = userEvent.setup();
		renderSection();
		// Open the Radix Select; assert all seven default labels rendered.
		const trigger = screen.getByLabelText(/category for next upload/i);
		await user.click(trigger);
		for (const label of [
			"Lease",
			"Receipt",
			"Tax return",
			"Inspection report",
			"Maintenance invoice",
			"Insurance",
			"Other",
		]) {
			expect(
				await screen.findByRole("option", {
					name: new RegExp(`^${escapeRegExp(label)}$`, "i"),
				}),
			).toBeInTheDocument();
		}
	});

	it("re-syncs the upload category if the loaded set excludes the current value", async () => {
		// Initial render: hook returns SEVEN_DEFAULTS (which includes 'other'),
		// upload submits with 'other'. Then re-render with hook returning a
		// reduced set that excludes 'other'; useEffect should re-sync to the
		// first available slug.
		const reducedSet = SEVEN_DEFAULTS.filter((c) => c.slug !== "other");
		mockUseDocumentCategories.mockReturnValue({
			categories: reducedSet,
			isLoading: false,
			isError: false,
		});
		mockUseQuery.mockReturnValue(emptyList());
		mockUploadMutate.mockResolvedValue({});
		renderSection();

		const input = document.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["fake pdf"], "resync.pdf", {
			type: "application/pdf",
		});
		fireEvent.change(input, { target: { files: [file] } });
		await waitFor(() => {
			expect(mockUploadMutate).toHaveBeenCalledTimes(1);
		});
		// reducedSet's first slug is 'lease' — useEffect re-synced category.
		expect(mockUploadMutate).toHaveBeenCalledWith(
			expect.objectContaining({ category: "lease" }),
		);
	});

	it("renders an error state with Try again button when the query errors", () => {
		mockUseQuery.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});
		renderSection();
		expect(
			screen.getByText(/couldn't load your documents/i),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /try again/i }),
		).toBeInTheDocument();
	});

	/**
	 * D-11 — the two mutations that change what "Recently added" should show.
	 *
	 * Scope, stated precisely: it is NOT true that nothing invalidated
	 * `documentSearchQueries` before this. CategoriesSettings' `invalidateAll`
	 * (`categories-settings.tsx`) reaches it indirectly through the broad
	 * `["documents"]` prefix (its comment names the search key but its actual
	 * call is `documentQueries.all()`). The gap these two tests close is that
	 * no document UPLOAD or DELETE mutation reached it — and those are exactly
	 * the two mutations that make the /documents landing's preview wrong.
	 *
	 * Both assert BOTH keys. The entity-scoped assertion is what proves the
	 * change is ADDITIVE: `["documents","search"]` does not prefix-match
	 * `["documents","list",…]` in either direction, so dropping the original
	 * call would silently break this detail page's own list.
	 */
	function invalidatedKeys(
		calls: readonly (readonly unknown[])[],
	): unknown[][] {
		return calls
			.map((call) => (call[0] as { queryKey?: unknown } | undefined)?.queryKey)
			.filter((key): key is unknown[] => Array.isArray(key));
	}

	it("invalidates the document-search key after an upload (D-11)", async () => {
		mockUseQuery.mockReturnValue(emptyList());
		mockUploadMutate.mockResolvedValue({});
		// Spy the PROTOTYPE: `renderSection` builds its QueryClient internally and
		// the component reaches it through `useQueryClient()`, so there is no
		// instance to spy on from out here.
		const spy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
		try {
			renderSection();
			const input = document.querySelector(
				'input[type="file"]',
			) as HTMLInputElement;
			const file = new File(["fake pdf"], "lease.pdf", {
				type: "application/pdf",
			});
			fireEvent.change(input, { target: { files: [file] } });

			await waitFor(() => {
				expect(mockUploadMutate).toHaveBeenCalledTimes(1);
			});
			await waitFor(() => {
				expect(invalidatedKeys(spy.mock.calls).length).toBeGreaterThan(0);
			});

			const keys = invalidatedKeys(spy.mock.calls);
			// Real factories, never literal arrays (ZT-9).
			expect(keys).toContainEqual(documentSearchQueries.all());
			expect(keys).toContainEqual(
				documentQueries.list({ entityType: "property", entityId: ENTITY_ID })
					.queryKey,
			);
		} finally {
			spy.mockRestore();
		}
	});

	it("invalidates the same keys on the delete path (D-11)", () => {
		mockUseQuery.mockReturnValue(emptyList());
		const spy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
		try {
			renderSection();
			// This assertion alone is the wiring pin: it fails if anyone removes
			// `onSuccess: invalidateListAndDashboard` from `deleteMutation`.
			expect(capturedDeleteOnSuccess).toBeDefined();
			capturedDeleteOnSuccess?.();

			// Deliberately narrower than the upload test: this proves the delete
			// path REACHES the shared callback and that the callback invalidates
			// both keys. It does not re-prove the callback's body through a real
			// interaction — the upload test above already does that.
			const keys = invalidatedKeys(spy.mock.calls);
			expect(keys).toContainEqual(documentSearchQueries.all());
			expect(keys).toContainEqual(
				documentQueries.list({ entityType: "property", entityId: ENTITY_ID })
					.queryKey,
			);
		} finally {
			spy.mockRestore();
		}
	});

	// v2.4 Phase 59 widened beyond property to lease/tenant/maintenance_request.
	// v2.5 Phase 62 added inspection. Phase 66.4 added expense, which has its
	// own receipt copy (S3); every other entity keeps the strings below byte
	// for byte (snapshotted from the pre-66.4 component).
	const GENERIC_COPY: Record<
		Exclude<DocumentEntityType, "expense">,
		{ description: string; inputLabel: string }
	> = {
		property: {
			description:
				"Attach PDFs or images you want to keep alongside this property.",
			inputLabel: "Upload property documents",
		},
		lease: {
			description:
				"Attach PDFs or images you want to keep alongside this lease.",
			inputLabel: "Upload lease documents",
		},
		tenant: {
			description:
				"Attach PDFs or images you want to keep alongside this tenant.",
			inputLabel: "Upload tenant documents",
		},
		maintenance_request: {
			description:
				"Attach PDFs or images you want to keep alongside this maintenance request.",
			inputLabel: "Upload maintenance request documents",
		},
		inspection: {
			description:
				"Attach PDFs or images you want to keep alongside this inspection.",
			inputLabel: "Upload inspection documents",
		},
	};
	const GENERIC_ENTITY_TYPES = DOCUMENT_ENTITY_TYPES.filter(
		(t): t is Exclude<DocumentEntityType, "expense"> => t !== "expense",
	);

	it("covers every entity type: the generic five plus expense", () => {
		expect([...GENERIC_ENTITY_TYPES, "expense"].sort()).toEqual(
			[...DOCUMENT_ENTITY_TYPES].sort(),
		);
	});

	describe.each(GENERIC_ENTITY_TYPES)("entity type %s", (entityType) => {
		it("renders empty state with upload CTA", () => {
			mockUseQuery.mockReturnValue(emptyList());
			renderSection(entityType);
			expect(screen.getByText(/no documents attached/i)).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /upload your first document/i }),
			).toBeInTheDocument();
		});

		it("keeps its description, empty copy and input label byte for byte", () => {
			mockUseQuery.mockReturnValue(emptyList());
			const { container } = renderSection(entityType);
			const copy = GENERIC_COPY[entityType];
			expect(
				container.querySelector('[data-slot="card-description"]')?.textContent,
			).toBe(copy.description);
			expect(screen.getByText("No documents attached")).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Upload your first document" }),
			).toBeInTheDocument();
			expect(screen.getByLabelText(copy.inputLabel)).toHaveAttribute(
				"type",
				"file",
			);
			expect(
				container.querySelector('[data-slot="card-title"]')?.textContent,
			).toBe("Documents");
		});
	});

	describe("expense receipts (S3, UI-07)", () => {
		it("shows the receipt copy for entityType expense", () => {
			mockUseQuery.mockReturnValue(emptyList());
			renderSection("expense");
			expect(
				screen.getByText("Photos or PDFs of the receipt, up to 10 MB each."),
			).toBeInTheDocument();
			expect(screen.getByText("No receipts attached")).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Upload a receipt" }),
			).toBeInTheDocument();
			expect(screen.getByLabelText("Upload expense receipts")).toHaveAttribute(
				"type",
				"file",
			);
			expect(
				screen.queryByText(/no documents attached/i),
			).not.toBeInTheDocument();
		});

		it("opens on the Receipt category when defaultCategory is receipt", async () => {
			mockUseQuery.mockReturnValue(emptyList());
			mockUploadMutate.mockResolvedValue({});
			renderSection("expense", { defaultCategory: "receipt" });

			expect(
				screen.getByLabelText(/category for next upload/i),
			).toHaveTextContent("Receipt");

			const input = screen.getByLabelText("Upload expense receipts");
			const file = new File(["fake pdf"], "receipt.pdf", {
				type: "application/pdf",
			});
			fireEvent.change(input, { target: { files: [file] } });

			await waitFor(() => {
				expect(mockUploadMutate).toHaveBeenCalledTimes(1);
			});
			expect(mockUploadMutate).toHaveBeenCalledWith(
				expect.objectContaining({
					category: "receipt",
					entityType: "expense",
					entityId: ENTITY_ID,
				}),
			);
		});

		// 66.4-22 review finding 4: an owner who deleted the receipt category
		// through the API. The upload re-creates it (ensureReceiptCategory), so
		// the Select must keep it chosen rather than swap to the first other
		// category, and the batch must refetch the categories.
		it("keeps Receipt chosen when the loaded categories lack it, then refetches them", async () => {
			const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
			mockUseDocumentCategories.mockReturnValue({
				categories: SEVEN_DEFAULTS.filter((c) => c.slug !== "receipt"),
				isLoading: false,
				isError: false,
			});
			mockUseQuery.mockReturnValue(emptyList());
			mockUploadMutate.mockResolvedValue({});
			renderSection("expense", {
				embedded: true,
				title: "Receipts",
				defaultCategory: "receipt",
			});

			const trigger = screen.getByLabelText(/category for next upload/i);
			expect(trigger).toHaveTextContent("Receipt");
			await userEvent.click(trigger);
			expect(
				await screen.findByRole("option", { name: "Receipt" }),
			).toBeInTheDocument();
			expect(screen.getByRole("option", { name: "Lease" })).toBeInTheDocument();
			await userEvent.keyboard("{Escape}");

			fireEvent.change(screen.getByLabelText("Upload expense receipts"), {
				target: {
					files: [
						new File(["fake pdf"], "receipt.pdf", { type: "application/pdf" }),
					],
				},
			});
			await waitFor(() => expect(mockUploadMutate).toHaveBeenCalledTimes(1));
			expect(mockUploadMutate).toHaveBeenCalledWith(
				expect.objectContaining({ category: "receipt", entityType: "expense" }),
			);
			await waitFor(() =>
				expect(invalidate).toHaveBeenCalledWith({
					queryKey: ["documentCategories"],
				}),
			);
			invalidate.mockRestore();
		});

		it("does not refetch the categories when the receipt category exists", async () => {
			const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
			mockUseQuery.mockReturnValue(emptyList());
			mockUploadMutate.mockResolvedValue({});
			renderSection("expense", { defaultCategory: "receipt" });

			fireEvent.change(screen.getByLabelText("Upload expense receipts"), {
				target: {
					files: [
						new File(["fake pdf"], "receipt.pdf", { type: "application/pdf" }),
					],
				},
			});
			await waitFor(() => expect(mockUploadMutate).toHaveBeenCalledTimes(1));
			await waitFor(() => expect(invalidate).toHaveBeenCalled());
			expect(invalidate).not.toHaveBeenCalledWith({
				queryKey: ["documentCategories"],
			});
			invalidate.mockRestore();
		});

		it("still swaps a missing default for another entity type, which nothing re-creates", () => {
			mockUseDocumentCategories.mockReturnValue({
				categories: SEVEN_DEFAULTS.filter((c) => c.slug !== "receipt"),
				isLoading: false,
				isError: false,
			});
			mockUseQuery.mockReturnValue(emptyList());
			renderSection("property", { defaultCategory: "receipt" });
			expect(
				screen.getByLabelText(/category for next upload/i),
			).toHaveTextContent("Lease");
		});

		it("keeps Other as the initial category without defaultCategory", () => {
			mockUseQuery.mockReturnValue(emptyList());
			renderSection("expense");
			expect(
				screen.getByLabelText(/category for next upload/i),
			).toHaveTextContent("Other");
		});

		it("embedded renders a section labelled by its h3 and no Card", () => {
			mockUseQuery.mockReturnValue(emptyList());
			const { container } = renderSection("expense", {
				embedded: true,
				title: "Receipts",
				defaultCategory: "receipt",
			});
			const heading = screen.getByRole("heading", {
				level: 3,
				name: "Receipts",
			});
			const section = screen.getByRole("region", { name: "Receipts" });
			expect(section.tagName).toBe("SECTION");
			expect(section).toHaveAttribute("aria-labelledby", heading.id);
			expect(container.querySelector('[data-slot="card"]')).toBeNull();
			expect(container.querySelector('[data-slot="card-header"]')).toBeNull();
			expect(container.querySelector('[data-slot="card-content"]')).toBeNull();
			expect(
				screen.getByText("Photos or PDFs of the receipt, up to 10 MB each."),
			).toBeInTheDocument();
			expect(
				screen.getByLabelText(/category for next upload/i),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Upload" }),
			).toBeInTheDocument();
		});

		it("embedded appends the count to the title when receipts exist", () => {
			mockUseQuery.mockReturnValue(
				list([
					{
						id: "doc-1",
						entity_type: "expense",
						entity_id: ENTITY_ID,
						document_type: "receipt",
						mime_type: "image/jpeg",
						file_path: `expense/${ENTITY_ID}/1-receipt.jpg`,
						storage_url: `expense/${ENTITY_ID}/1-receipt.jpg`,
						file_size: 2048,
						title: "receipt.jpg",
						tags: null,
						description: null,
						owner_user_id: "owner-1",
						created_at: "2026-12-04T00:00:00Z",
						signed_url: "https://example.com/signed/receipt.jpg",
					},
				]),
			);
			renderSection("expense", { embedded: true, title: "Receipts" });
			expect(
				screen.getByRole("heading", { level: 3, name: "Receipts (1)" }),
			).toBeInTheDocument();
		});

		it("without embedded keeps the Card and the Documents title", () => {
			mockUseQuery.mockReturnValue(emptyList());
			const { container } = renderSection("property");
			expect(container.querySelector('[data-slot="card"]')).not.toBeNull();
			expect(screen.queryByRole("region")).not.toBeInTheDocument();
			expect(
				container.querySelector('[data-slot="card-title"]')?.textContent,
			).toBe("Documents");
		});
	});
});
