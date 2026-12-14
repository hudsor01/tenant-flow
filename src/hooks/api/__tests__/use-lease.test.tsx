/**
 * Lease Hooks Tests
 *
 * Tests lease hooks for:
 * - Correct query configuration
 * - Mutation hooks with cache invalidation
 * - Error handling
 * - Disabled state when ID is empty
 *
 * Updated for the token-based lease e-signature migration:
 * - CRUD mutations use supabase-js PostgREST directly
 * - Signature mutations call the lease-signature Edge Function via fetch
 * - useSignedDocumentUrl reads signed_document_path then mints a Storage signed URL
 *
 * @vitest-environment jsdom
 */

import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { transformLease } from "#components/leases/table/lease-utils";
import { DiagnosticError } from "#lib/diagnostic-error";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { tierGateRefusal } from "../../../../supabase/functions/_shared/tier-gate-decision";
import {
	EXPIRING_LEASE_WINDOW_DAYS,
	type LeaseListRow,
	leaseQueries,
} from "../query-keys/lease-keys";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { tenantQueries } from "../query-keys/tenant-keys";
import { unitQueries } from "../query-keys/unit-keys";
import {
	useLeaseList,
	useLeaseSignatureStatus,
	useSignedDocumentUrl,
} from "../use-lease";
import {
	useRenewLeaseMutation,
	useTerminateLeaseMutation,
} from "../use-lease-lifecycle-mutations";
import {
	useCreateLeaseMutation,
	useUpdateLeaseMutation,
} from "../use-lease-mutations";
import {
	useCancelSignatureRequestMutation,
	useFinalizeSignedLeaseMutation,
	useResendSignatureRequestMutation,
	useSendLeaseForSignatureMutation,
	useSignLeaseAsOwnerMutation,
} from "../use-lease-signature-mutations";

// Mock logger
vi.mock("#lib/frontend-logger", () => ({
	logger: {
		info: vi.fn(),
		error: vi.fn(),
		warn: vi.fn(),
		debug: vi.fn(),
	},
	createLogger: () => ({
		info: vi.fn(),
		error: vi.fn(),
		warn: vi.fn(),
		debug: vi.fn(),
	}),
}));

// Mock toast
vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

// Mock Sentry (used by handlePostgrestError + handleMutationError)
vi.mock("@sentry/nextjs", () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn(),
}));

// Mock useUser hook
vi.mock("#hooks/api/use-auth", () => ({
	useUser: () => ({
		data: { id: "user-123", email: "owner@example.com" },
	}),
}));

// Supabase mock with configurable from() responses
const supabaseFromMock = vi.fn();
const supabaseRpcMock = vi.fn();
const supabaseStorageFromMock = vi.fn();
const supabaseAuthGetUserMock = vi.fn();
const supabaseAuthGetSessionMock = vi.fn();

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: supabaseFromMock,
		rpc: supabaseRpcMock,
		storage: { from: supabaseStorageFromMock },
		auth: {
			getUser: supabaseAuthGetUserMock,
			getSession: supabaseAuthGetSessionMock,
		},
	}),
}));

// Mock getCachedUser for RPC-based stats queries
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: vi.fn(() =>
		Promise.resolve({ id: "user-123", email: "owner@example.com" }),
	),
}));

// Mock global fetch for Edge Function calls
const fetchMock = vi.fn();

// Wrapper for hooks
function createWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});

	return function Wrapper({ children }: { children: ReactNode }) {
		return (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		);
	};
}

// Exposes a spy on the client's invalidateQueries so a mutation's cache-key
// targeting can be asserted (DATA-02/06/18).
function createSpyWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
	function Wrapper({ children }: { children: ReactNode }) {
		return (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		);
	}
	return { Wrapper, invalidateSpy };
}

function invalidatedKeys(spy: {
	mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> };
}): string[] {
	return spy.mock.calls.map((c) =>
		JSON.stringify((c[0] as { queryKey?: unknown })?.queryKey),
	);
}

// Set up global fetch mock before tests
vi.stubGlobal("fetch", fetchMock);

// Sample lease data matching DB schema
const mockLease = {
	id: "lease-123",
	unit_id: "unit-456",
	primary_tenant_id: "tenant-789",
	owner_user_id: "user-123",
	start_date: "2024-01-01",
	end_date: "2025-01-01",
	rent_amount: 1500,
	rent_currency: "USD",
	security_deposit: 1500,
	payment_day: 1,
	lease_status: "active",
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
};

const mockSignatureStatus = {
	id: "lease-123",
	lease_status: "pending_signature",
	owner_signed_at: "2024-01-15T10:00:00Z",
	tenant_signed_at: null,
	sent_for_signature_at: "2024-01-14T10:00:00Z",
};

describe("Query Hooks", () => {
	beforeEach(() => {
		vi.clearAllMocks();

		supabaseAuthGetUserMock.mockResolvedValue({
			data: { user: { id: "user-123" } },
		});

		supabaseAuthGetSessionMock.mockResolvedValue({
			data: { session: { access_token: "mock-token" } },
		});

		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({ success: true }),
		});

		// Default: from('leases') returns a query chain with mock lease data
		supabaseFromMock.mockImplementation((table: string) => {
			if (table === "leases") {
				return createQueryChain({ data: mockLease, count: 1 });
			}
			return createQueryChain({ data: null });
		});
	});

	describe("leaseQueries.detail", () => {
		it("should query leases table by ID", async () => {
			const { result } = renderHook(
				() => useQuery(leaseQueries.detail("lease-123")),
				{
					wrapper: createWrapper(),
				},
			);

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});

		it("should not fetch when ID is empty", () => {
			const { result } = renderHook(() => useQuery(leaseQueries.detail("")), {
				wrapper: createWrapper(),
			});

			expect(result.current.isFetching).toBe(false);
		});
	});

	describe("useLeaseList", () => {
		it("should query leases with count for list", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: [mockLease], count: 1 });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(() => useLeaseList(), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});

		it("should query leases with filters when provided", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: [], count: 0 });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(
				() => useLeaseList({ status: "active", limit: 25, offset: 10 }),
				{ wrapper: createWrapper() },
			);

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});
	});

	describe("useLeaseSignatureStatus", () => {
		it("derives owner/tenant/both-signed booleans from the raw timestamps", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: mockSignatureStatus });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(
				() => useLeaseSignatureStatus("lease-123"),
				{ wrapper: createWrapper() },
			);

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
			// owner_signed_at set, tenant_signed_at null → owner signed, not both.
			expect(result.current.data).toMatchObject({
				owner_signed: true,
				tenant_signed: false,
				both_signed: false,
				sent_for_signature_at: "2024-01-14T10:00:00Z",
			});
		});

		it("derives both_signed=true when both timestamps are set", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: {
							...mockSignatureStatus,
							lease_status: "active",
							tenant_signed_at: "2024-01-16T10:00:00Z",
						},
					});
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(
				() => useLeaseSignatureStatus("lease-123"),
				{ wrapper: createWrapper() },
			);

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});
			expect(result.current.data).toMatchObject({
				owner_signed: true,
				tenant_signed: true,
				both_signed: true,
			});
		});

		it("should not fetch when lease ID is empty", () => {
			const { result } = renderHook(() => useLeaseSignatureStatus(""), {
				wrapper: createWrapper(),
			});

			expect(result.current.isFetching).toBe(false);
		});
	});

	describe("useSignedDocumentUrl", () => {
		it("reads signed_document_path then mints a Storage signed URL", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: { signed_document_path: "lease/lease-123/signed-lease.pdf" },
					});
				}
				return createQueryChain({ data: null });
			});
			const createSignedUrlMock = vi.fn().mockResolvedValue({
				data: { signedUrl: "https://storage.example/signed.pdf" },
				error: null,
			});
			supabaseStorageFromMock.mockReturnValue({
				createSignedUrl: createSignedUrlMock,
			});

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
			expect(supabaseStorageFromMock).toHaveBeenCalledWith("tenant-documents");
			expect(createSignedUrlMock).toHaveBeenCalledWith(
				"lease/lease-123/signed-lease.pdf",
				60 * 60,
			);
			expect(result.current.data?.document_url).toBe(
				"https://storage.example/signed.pdf",
			);
		});

		it("returns null without touching Storage when no document is stored", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: { signed_document_path: null } });
				}
				return createQueryChain({ data: null });
			});
			supabaseStorageFromMock.mockReturnValue({ createSignedUrl: vi.fn() });

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});
			expect(result.current.data?.document_url).toBeNull();
			expect(supabaseStorageFromMock).not.toHaveBeenCalled();
		});

		it("errors when the Storage signed-URL mint fails", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: { signed_document_path: "lease/lease-123/signed-lease.pdf" },
					});
				}
				return createQueryChain({ data: null });
			});
			supabaseStorageFromMock.mockReturnValue({
				createSignedUrl: vi
					.fn()
					.mockResolvedValue({ data: null, error: { message: "boom" } }),
			});

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isError).toBe(true);
			});
		});

		it("errors without minting a URL when the stored path fails the storage path check", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: {
							signed_document_path: "lease/lease-123/%2e%2e/%2e%2e/other.pdf",
						},
					});
				}
				return createQueryChain({ data: null });
			});
			const createSignedUrlMock = vi.fn();
			supabaseStorageFromMock.mockReturnValue({
				createSignedUrl: createSignedUrlMock,
			});

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isError).toBe(true);
			});
			expect(result.current.error).toBeInstanceOf(DiagnosticError);
			expect(createSignedUrlMock).not.toHaveBeenCalled();
		});

		it("flags finalizing when both parties signed but no document path yet", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: {
							signed_document_path: null,
							owner_signed_at: "2026-01-01T00:00:00Z",
							tenant_signed_at: "2026-01-02T00:00:00Z",
						},
					});
				}
				return createQueryChain({ data: null });
			});
			supabaseStorageFromMock.mockReturnValue({ createSignedUrl: vi.fn() });

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});
			expect(result.current.data?.finalizing).toBe(true);
			expect(result.current.data?.document_url).toBeNull();
			expect(supabaseStorageFromMock).not.toHaveBeenCalled();
		});

		it("does not flag finalizing when only one party has signed", async () => {
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({
						data: {
							signed_document_path: null,
							owner_signed_at: "2026-01-01T00:00:00Z",
							tenant_signed_at: null,
						},
					});
				}
				return createQueryChain({ data: null });
			});
			supabaseStorageFromMock.mockReturnValue({ createSignedUrl: vi.fn() });

			const { result } = renderHook(() => useSignedDocumentUrl("lease-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});
			expect(result.current.data?.finalizing).toBe(false);
		});

		it("should not fetch when disabled", () => {
			const { result } = renderHook(
				() => useSignedDocumentUrl("lease-123", false),
				{ wrapper: createWrapper() },
			);

			expect(result.current.isFetching).toBe(false);
		});

		it("polls while finalizing but stops after the bound is reached", () => {
			const opts = leaseQueries.signedDocument("lease-123");
			const interval = opts.refetchInterval as (q: unknown) => number | false;
			const q = (finalizing: boolean, dataUpdateCount: number) => ({
				state: { data: { finalizing }, dataUpdateCount },
			});
			// Finalizing and under the cap → keep polling.
			expect(interval(q(true, 5))).toBe(4000);
			// Finalizing but past the cap → stop (manual re-check takes over).
			expect(interval(q(true, 30))).toBe(false);
			// Settled (not finalizing) → stop immediately.
			expect(interval(q(false, 1))).toBe(false);
		});
	});
});

describe("Mutation Hooks", () => {
	beforeEach(() => {
		vi.clearAllMocks();

		supabaseAuthGetUserMock.mockResolvedValue({
			data: { user: { id: "user-123" } },
		});

		supabaseAuthGetSessionMock.mockResolvedValue({
			data: { session: { access_token: "mock-token" } },
		});

		// Default fetch mock for Edge Function calls
		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({ success: true }),
		});

		supabaseFromMock.mockImplementation((table: string) => {
			if (table === "leases") {
				return createQueryChain({ data: mockLease });
			}
			return createQueryChain({ data: null });
		});
	});

	describe("useCreateLeaseMutation", () => {
		it("should insert into leases table via PostgREST", async () => {
			const { result } = renderHook(() => useCreateLeaseMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync({
				unit_id: "unit-456",
				primary_tenant_id: "tenant-789",
				start_date: "2024-01-01",
				end_date: "2025-01-01",
				rent_amount: 1500,
				rent_currency: "USD",
				security_deposit: 1500,
				payment_day: 1,
				tenant_ids: ["tenant-789"],
				lease_status: "draft",
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});
	});

	describe("useUpdateLeaseMutation", () => {
		it("should update leases table via PostgREST", async () => {
			const updatedLease = { ...mockLease, rent_amount: 1600 };
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: updatedLease });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(() => useUpdateLeaseMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync({
				id: "lease-123",
				data: { rent_amount: 1600 },
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});

		it("invalidates the lease detail key on update (DATA-06)", async () => {
			supabaseFromMock.mockImplementation((table: string) =>
				createQueryChain({
					data: table === "leases" ? { ...mockLease, rent_amount: 1600 } : null,
				}),
			);
			const { Wrapper, invalidateSpy } = createSpyWrapper();
			const { result } = renderHook(() => useUpdateLeaseMutation(), {
				wrapper: Wrapper,
			});

			await result.current.mutateAsync({
				id: "lease-123",
				data: { rent_amount: 1600 },
			});

			// The detail page reads the embed-carrying leaseQueries.detail(id); it
			// must be invalidated so the units/properties embeds refetch.
			expect(invalidatedKeys(invalidateSpy)).toContain(
				JSON.stringify(leaseQueries.detail("lease-123").queryKey),
			);
		});
	});

	describe("useTerminateLeaseMutation", () => {
		it("should update lease_status to terminated in leases table", async () => {
			const terminatedLease = { ...mockLease, lease_status: "terminated" };
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: terminatedLease });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(() => useTerminateLeaseMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync("lease-123");

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});

		it("invalidates the terminated lease's detail and its nested history (FIX-05)", async () => {
			supabaseFromMock.mockImplementation((table: string) =>
				createQueryChain({
					data:
						table === "leases"
							? { ...mockLease, lease_status: "terminated" }
							: null,
				}),
			);
			const queryClient = new QueryClient({
				defaultOptions: {
					queries: { retry: false },
					mutations: { retry: false },
				},
			});
			const detailKey = leaseQueries.detail("lease-123").queryKey;
			const historyKey = leaseQueries.history("lease-123").queryKey;
			const otherDetailKey = leaseQueries.detail("lease-999").queryKey;
			// Seed through untagged copies: only the entries' existence matters.
			const seed = (key: readonly unknown[], data: unknown) =>
				queryClient.setQueryData([...key], data);
			seed(detailKey, { id: "lease-123" });
			seed(historyKey, []);
			seed(otherDetailKey, { id: "lease-999" });
			function Wrapper({ children }: { children: ReactNode }) {
				return (
					<QueryClientProvider client={queryClient}>
						{children}
					</QueryClientProvider>
				);
			}

			const { result } = renderHook(() => useTerminateLeaseMutation(), {
				wrapper: Wrapper,
			});
			await result.current.mutateAsync("lease-123");

			// Terminate returns a bare row, so the detail is refetched, not
			// written; its timeline's history key sits under it and refreshes too.
			expect(queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true);
			expect(queryClient.getQueryState(historyKey)?.isInvalidated).toBe(true);
			expect(queryClient.getQueryState(otherDetailKey)?.isInvalidated).toBe(
				false,
			);
		});

		it("still invalidates lists, tenant lists, units and the dashboard on terminate", async () => {
			const { Wrapper, invalidateSpy } = createSpyWrapper();
			const { result } = renderHook(() => useTerminateLeaseMutation(), {
				wrapper: Wrapper,
			});

			await result.current.mutateAsync("lease-123");

			const keys = invalidatedKeys(invalidateSpy);
			expect(keys).toContain(JSON.stringify(leaseQueries.lists()));
			expect(keys).toContain(JSON.stringify(tenantQueries.lists()));
			expect(keys).toContain(JSON.stringify(unitQueries.all()));
			expect(keys).toContain(JSON.stringify(ownerDashboardKeys.all));
		});
	});

	describe("useRenewLeaseMutation", () => {
		it("should update end_date in leases table", async () => {
			const renewedLease = { ...mockLease, end_date: "2026-01-01" };
			supabaseFromMock.mockImplementation((table: string) => {
				if (table === "leases") {
					return createQueryChain({ data: renewedLease });
				}
				return createQueryChain({ data: null });
			});

			const { result } = renderHook(() => useRenewLeaseMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync({
				id: "lease-123",
				data: { end_date: "2026-01-01" },
			});

			expect(supabaseFromMock).toHaveBeenCalledWith("leases");
		});

		it("invalidates detail + tenant/unit views on renew (DATA-02/18)", async () => {
			supabaseFromMock.mockImplementation((table: string) =>
				createQueryChain({
					data:
						table === "leases"
							? { ...mockLease, end_date: "2026-01-01" }
							: null,
				}),
			);
			const { Wrapper, invalidateSpy } = createSpyWrapper();
			const { result } = renderHook(() => useRenewLeaseMutation(), {
				wrapper: Wrapper,
			});

			await result.current.mutateAsync({
				id: "lease-123",
				data: { end_date: "2026-01-01" },
			});

			// Renew flips lease_status→active (unit may flip occupied via trigger)
			// and changes end_date/rent embedded in tenant list rows: detail, tenant
			// lists, and unit queries must all be invalidated.
			const keys = invalidatedKeys(invalidateSpy);
			expect(keys).toContain(
				JSON.stringify(leaseQueries.detail("lease-123").queryKey),
			);
			expect(keys).toContain(JSON.stringify(tenantQueries.lists()));
			expect(keys).toContain(JSON.stringify(unitQueries.all()));
		});
	});

	describe("useSendLeaseForSignatureMutation", () => {
		it("should call lease-signature Edge Function with send action", async () => {
			const { result } = renderHook(() => useSendLeaseForSignatureMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync({
				leaseId: "lease-123",
				message: "Please sign this lease",
				missingFields: {
					immediate_family_members: "John, Jane",
					landlord_notice_address: "123 Main St",
				},
			});

			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/functions/v1/lease-signature"),
				expect.objectContaining({
					method: "POST",
					body: expect.stringContaining('"action":"send"'),
				}),
			);
			expect(fetchMock).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					body: expect.stringContaining('"leaseId":"lease-123"'),
				}),
			);
		});
	});

	describe("useSignLeaseAsOwnerMutation", () => {
		it("should call lease-signature Edge Function with sign-owner action", async () => {
			const { result } = renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync("lease-123");

			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/functions/v1/lease-signature"),
				expect.objectContaining({
					method: "POST",
					body: expect.stringContaining('"action":"sign-owner"'),
				}),
			);
			// The endpoint hard-requires affirmative consent (400 otherwise) — pin it.
			expect(fetchMock).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					body: expect.stringContaining('"consent":true'),
				}),
			);
		});

		it("invalidates the owner dashboard after a successful sign", async () => {
			const queryClient = new QueryClient({
				defaultOptions: {
					queries: { retry: false },
					mutations: { retry: false },
				},
			});
			const spy = vi.spyOn(queryClient, "invalidateQueries");
			const wrapper = ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={queryClient}>
					{children}
				</QueryClientProvider>
			);
			const { result } = renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper,
			});

			await result.current.mutateAsync("lease-123");

			expect(spy).toHaveBeenCalledWith(
				expect.objectContaining({ queryKey: ownerDashboardKeys.all }),
			);
		});

		it("refreshes the lease's Documents list and the vault search, where finalize files the signed copy", async () => {
			const { Wrapper, invalidateSpy } = createSpyWrapper();
			const { result } = renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper: Wrapper,
			});

			await result.current.mutateAsync("lease-123");

			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: ["documents", "list", "lease", "lease-123"],
			});
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: ["documents", "search"],
			});
		});
	});

	describe("useFinalizeSignedLeaseMutation", () => {
		it("refreshes the signed document, the lease, its Documents list, the vault search and the dashboard", async () => {
			const { Wrapper, invalidateSpy } = createSpyWrapper();
			const { result } = renderHook(() => useFinalizeSignedLeaseMutation(), {
				wrapper: Wrapper,
			});

			await result.current.mutateAsync("lease-123");

			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/functions/v1/lease-signature"),
				expect.objectContaining({
					body: expect.stringContaining('"action":"finalize"'),
				}),
			);
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: leaseQueries.signedDocument("lease-123").queryKey,
			});
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: leaseQueries.detail("lease-123").queryKey,
			});
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: ownerDashboardKeys.all,
			});
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: ["documents", "list", "lease", "lease-123"],
			});
			expect(invalidateSpy).toHaveBeenCalledWith({
				queryKey: ["documents", "search"],
			});
		});
	});

	describe("useCancelSignatureRequestMutation", () => {
		it("should call lease-signature Edge Function with cancel action", async () => {
			const { result } = renderHook(() => useCancelSignatureRequestMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync("lease-123");

			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/functions/v1/lease-signature"),
				expect.objectContaining({
					method: "POST",
					body: expect.stringContaining('"action":"cancel"'),
				}),
			);
		});
	});

	describe("useResendSignatureRequestMutation", () => {
		it("should call lease-signature Edge Function with resend action", async () => {
			const { result } = renderHook(() => useResendSignatureRequestMutation(), {
				wrapper: createWrapper(),
			});

			await result.current.mutateAsync({ leaseId: "lease-123" });

			expect(fetchMock).toHaveBeenCalledWith(
				expect.stringContaining("/functions/v1/lease-signature"),
				expect.objectContaining({
					method: "POST",
					body: expect.stringContaining('"action":"resend"'),
				}),
			);
		});
	});

	describe("signature mutation error handling", () => {
		it("surfaces the Edge Function error message on a non-ok response", async () => {
			const consoleError = expectConsole("error");
			fetchMock.mockResolvedValueOnce({
				ok: false,
				json: async () => ({ error: "Tenant email is required" }),
			});
			const { result } = renderHook(() => useSendLeaseForSignatureMutation(), {
				wrapper: createWrapper(),
			});

			await expect(
				result.current.mutateAsync({
					leaseId: "lease-123",
					missingFields: {
						immediate_family_members: "",
						landlord_notice_address: "123 Main St",
					},
				}),
			).rejects.toMatchObject({
				message: expect.stringContaining("Tenant email is required"),
			});
			expect(consoleError).toHaveBeenCalledExactlyOnceWith(
				"[mutation] Send lease for signature failed",
				expect.objectContaining({ error: "Tenant email is required" }),
			);
		});

		// 66.2-39 fix round 4, Part 8n: the send's 402 toast follows the
		// refusal's reason. The bodies are the gate leaf's own.
		const sendArgs = {
			leaseId: "lease-123",
			missingFields: {
				immediate_family_members: "",
				landlord_notice_address: "123 Main St",
			},
		};
		async function sendRefused(body: Record<string, unknown>) {
			vi.mocked(toast.error).mockClear();
			fetchMock.mockResolvedValueOnce({ ok: false, json: async () => body });
			const { result } = renderHook(() => useSendLeaseForSignatureMutation(), {
				wrapper: createWrapper(),
			});
			await expect(result.current.mutateAsync(sendArgs)).rejects.toMatchObject({
				name: "PaywallError",
			});
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		}

		it("titles a past-due Growth owner's refusal for billing, not an upgrade", async () => {
			await sendRefused({
				...tierGateRefusal({
					onEntitledPlan: true,
					hasActiveSub: false,
					status: "past_due",
					upgradeSource: "esign_gate",
				}),
			});
			expect(toast.error).toHaveBeenCalledWith(
				"Billing needs attention",
				expect.objectContaining({
					description:
						"Your plan includes this, but it is paused while your subscription payment is past due. Update your payment method in Billing Settings.",
					action: expect.objectContaining({ label: "Billing Settings" }),
				}),
			);
		});

		it("titles a plan without e-sign as an upgrade, since no limit was reached", async () => {
			await sendRefused({
				...tierGateRefusal({
					onEntitledPlan: false,
					hasActiveSub: true,
					status: "active",
					upgradeSource: "esign_gate",
				}),
			});
			expect(toast.error).toHaveBeenCalledWith(
				"Upgrade required",
				expect.objectContaining({
					description: "This feature requires a Growth or Max subscription.",
					action: expect.objectContaining({ label: "Upgrade" }),
				}),
			);
		});

		it("keeps the meter's over-cap title, which names no reason", async () => {
			await sendRefused({
				error:
					"You've used all 25 lease e-signs included in your plan this month. Upgrade to Max for unlimited e-signs.",
				upgrade_required: true,
				upgrade_url: "/billing/plans?source=esign_quota",
			});
			expect(toast.error).toHaveBeenCalledWith(
				"E-sign limit reached",
				expect.objectContaining({
					action: expect.objectContaining({ label: "Upgrade" }),
				}),
			);
		});
	});
});

describe("Error Handling", () => {
	beforeEach(() => {
		vi.clearAllMocks();

		supabaseAuthGetUserMock.mockResolvedValue({
			data: { user: { id: "user-123" } },
		});

		supabaseAuthGetSessionMock.mockResolvedValue({
			data: { session: { access_token: "mock-token" } },
		});

		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({ success: true }),
		});
	});

	it("should handle PostgREST errors in query hooks", async () => {
		supabaseFromMock.mockImplementation(() =>
			createQueryChain({
				data: null,
				error: {
					code: "PGRST116",
					message: "Not found",
					details: null,
					hint: null,
				},
			}),
		);

		const { result } = renderHook(
			() => useQuery(leaseQueries.detail("lease-123")),
			{
				wrapper: createWrapper(),
			},
		);

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
	});

	it("should handle network errors", async () => {
		supabaseFromMock.mockImplementation(() => {
			throw new Error("Network error");
		});

		const { result } = renderHook(
			() => useQuery(leaseQueries.detail("lease-123")),
			{
				wrapper: createWrapper(),
			},
		);

		await waitFor(() => {
			expect(result.current.isError).toBe(true);
		});
	});

	it("should handle mutation errors from PostgREST", async () => {
		const consoleError = expectConsole("error");
		supabaseFromMock.mockImplementation(() =>
			createQueryChain({
				data: null,
				error: {
					code: "42501",
					message: "Permission denied",
					details: null,
					hint: null,
				},
			}),
		);

		const { result } = renderHook(() => useTerminateLeaseMutation(), {
			wrapper: createWrapper(),
		});

		await expect(result.current.mutateAsync("lease-123")).rejects.toBeTruthy();
		expect(consoleError).toHaveBeenCalledExactlyOnceWith(
			"[mutation] Terminate lease failed",
			expect.objectContaining({ error: "Permission denied" }),
		);
	});
});

describe("transformLease (LEASE-01 list embed shape)", () => {
	// A row as LEASE_LIST_SELECT returns it, fully typed with no casts.
	const baseLease: LeaseListRow = {
		id: "lease-list-1",
		unit_id: "unit-list-1",
		primary_tenant_id: "tenant-list-1",
		owner_user_id: "owner-1",
		start_date: "2026-01-01",
		end_date: "2026-12-31",
		rent_amount: 1800,
		lease_status: "active",
		tenant_signed_at: null,
		created_at: "2025-12-15T00:00:00Z",
		tenant: null,
		unit: null,
	};

	const listUnit: NonNullable<LeaseListRow["unit"]> = {
		id: "unit-list-1",
		unit_number: "12B",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 850,
		property: {
			id: "prop-list-1",
			name: "Maple Court",
			address_line1: "742 Maple Ave",
		},
	};

	const listTenant: NonNullable<LeaseListRow["tenant"]> = {
		id: "tenant-list-1",
		name: null,
		first_name: "Jane",
		last_name: "Renter",
	};

	it("renders the real tenant name, property name, and unit number from the aligned embed keys", () => {
		const lease: LeaseListRow = {
			...baseLease,
			tenant: listTenant,
			unit: listUnit,
		};

		const display = transformLease(lease);

		expect(display.tenantName).toBe("Jane Renter");
		expect(display.propertyName).toBe("Maple Court");
		expect(display.unitNumber).toBe("12B");
		// Guard against the LEASE-01 regression (all fallbacks).
		expect(display.tenantName).not.toBe("Unassigned");
		expect(display.propertyName).not.toBe("No Property");
		expect(display.unitNumber).not.toBe("N/A");
	});

	it("falls back to Unassigned / No Property / N/A when the tenant and unit relations are absent", () => {
		// A lease row whose embed resolved no tenant and no unit.
		const lease: LeaseListRow = { ...baseLease };

		const display = transformLease(lease);

		expect(display.tenantName).toBe("Unassigned");
		expect(display.propertyName).toBe("No Property");
		expect(display.unitNumber).toBe("N/A");
	});

	// COMP-12: the expiring window must use a local calendar-day diff, not a
	// UTC-midnight `new Date(end_date)` compared to a local `now` — the latter
	// dropped the "expiring" badge on the final day for users west of UTC.
	// System time is set to a fixed LOCAL date, and end_date strings are literal
	// calendar days, so these assertions hold in every timezone.
	const withEnd = (endDate: string, status: string): LeaseListRow => ({
		...baseLease,
		end_date: endDate,
		lease_status: status,
	});

	// QA 2026-11-29 F36: a month-to-month lease has no end date and never
	// expires.
	it("never marks a month-to-month lease as expiring", () => {
		const display = transformLease({ ...baseLease, end_date: null });
		expect(display.status).toBe("active");
		expect(display.endDate).toBeNull();
	});

	it("marks an active lease ending today as expiring", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
		try {
			expect(transformLease(withEnd("2026-06-15", "active")).status).toBe(
				"expiring",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	// The dashboard's 60-day window (EXPIRING_LEASE_WINDOW_DAYS): the leases
	// page said 30, so an owner saw "ending soon" leases there were not.
	it("marks an active lease ending in exactly 60 days as expiring", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
		try {
			expect(EXPIRING_LEASE_WINDOW_DAYS).toBe(60);
			expect(transformLease(withEnd("2026-08-14", "active")).status).toBe(
				"expiring",
			);
			// Inside 60 days, past the old 30-day edge.
			expect(transformLease(withEnd("2026-07-16", "active")).status).toBe(
				"expiring",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not mark a lease ending in 61 days as expiring", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
		try {
			expect(transformLease(withEnd("2026-08-15", "active")).status).toBe(
				"active",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not mark an already-past lease as expiring", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
		try {
			expect(transformLease(withEnd("2026-06-14", "active")).status).toBe(
				"active",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("only applies the expiring badge to active leases", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
		try {
			expect(transformLease(withEnd("2026-06-15", "draft")).status).toBe(
				"draft",
			);
		} finally {
			vi.useRealTimers();
		}
	});
});
