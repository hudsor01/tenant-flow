/**
 * Properties Hooks Tests
 *
 * Tests property hooks for:
 * - Correct query configuration (PostgREST direct via supabase-js)
 * - The disabled state for an empty id
 * - The property_images read behind usePropertyImages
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
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { propertyQueries } from "../query-keys/property-keys";
import { usePropertyImages, usePropertyList } from "../use-properties";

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

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn(),
}));

// Mock sonner toast
vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

// Supabase mock primitives using vi.hoisted() to avoid initialization errors
const {
	mockFrom,
	mockSelect,
	mockEq,
	mockOrder,
	mockLimit,
	mockGetUser,
	mockRpc,
	mockStorageFrom,
	mockGetPublicUrl,
} = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockSelect: vi.fn(),
	mockEq: vi.fn(),
	mockOrder: vi.fn(),
	mockLimit: vi.fn(),
	mockGetUser: vi.fn(),
	mockRpc: vi.fn(),
	mockStorageFrom: vi.fn(),
	mockGetPublicUrl: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: mockFrom,
		rpc: mockRpc,
		auth: {
			getUser: mockGetUser,
		},
		storage: {
			from: mockStorageFrom,
		},
	}),
}));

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

// Sample property data
const mockProperty = {
	id: "prop-123",
	owner_user_id: "user-1",
	name: "Test Property",
	address_line1: "123 Main St",
	address_line2: null,
	city: "Test City",
	state: "CA",
	postal_code: "12345",
	country: "US",
	property_type: "SINGLE_FAMILY",
	status: "active",
	date_sold: null,
	sale_price: null,
	acquisition_cost: null,
	acquisition_date: null,
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
};

describe("Query Hooks", () => {
	beforeEach(() => {
		vi.clearAllMocks();

		mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
		mockRpc.mockResolvedValue({ data: null, error: null });
	});

	describe("propertyQueries.detail", () => {
		it("should fetch property by ID using supabase.from", async () => {
			mockFrom.mockReturnValue(
				createQueryChain({ data: mockProperty, error: null }),
			);

			const { result } = renderHook(
				() => useQuery(propertyQueries.detail("prop-123")),
				{
					wrapper: createWrapper(),
				},
			);

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(mockFrom).toHaveBeenCalledWith("properties");
		});

		it("should not fetch when ID is empty", () => {
			const { result } = renderHook(
				() => useQuery(propertyQueries.detail("")),
				{
					wrapper: createWrapper(),
				},
			);

			expect(result.current.isFetching).toBe(false);
		});

		it("selects acquisition_cost and acquisition_date so edits don't wipe them (TYPE-01)", async () => {
			const chain = createQueryChain({ data: mockProperty, error: null });
			mockFrom.mockReturnValue(chain);

			const { result } = renderHook(
				() => useQuery(propertyQueries.detail("prop-123")),
				{
					wrapper: createWrapper(),
				},
			);

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			// If these columns aren't selected they arrive undefined and the edit
			// form submits explicit null, wiping them on every save.
			expect(chain.select).toHaveBeenCalledWith(
				expect.stringContaining("acquisition_cost"),
			);
			expect(chain.select).toHaveBeenCalledWith(
				expect.stringContaining("acquisition_date"),
			);
		});
	});

	describe("usePropertyList", () => {
		it("should fetch property list using supabase.from", async () => {
			mockFrom.mockReturnValue(
				createQueryChain({
					data: [mockProperty],
					error: null,
					count: 1,
				}),
			);

			const { result } = renderHook(() => usePropertyList(), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(mockFrom).toHaveBeenCalledWith("properties");
		});

		it("should select data array from response", async () => {
			mockFrom.mockReturnValue(
				createQueryChain({
					data: [mockProperty],
					error: null,
					count: 1,
				}),
			);

			const { result } = renderHook(() => usePropertyList(), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess).toBe(true);
			});

			// mapPropertyRow: the selected columns, with no search_vector.
			expect(result.current.data).toEqual([
				{ ...mockProperty, search_vector: null },
			]);
		});
	});
});

describe("propertyQueries.deletedSelectOptions (66.4-22 review cycle 3)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("reads only soft-deleted properties, in keyset pages, sorted by name", async () => {
		const chain = createQueryChain({
			data: [
				{ id: "p1", name: "Oak House" },
				{ id: "p2", name: "Gamma Flats" },
			],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const { result } = renderHook(
			() => useQuery(propertyQueries.deletedSelectOptions()),
			{ wrapper: createWrapper() },
		);
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(mockFrom).toHaveBeenCalledWith("properties");
		expect(chain.select).toHaveBeenCalledWith("id, name");
		expect(chain.eq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.order).toHaveBeenCalledWith("id", { ascending: true });
		expect(chain.limit).toHaveBeenCalledWith(1000);
		expect(result.current.data?.map((p) => p.name)).toEqual([
			"Gamma Flats",
			"Oak House",
		]);
	});

	// 66.4-22 review cycle 17: mapped at the boundary, as the picker's rows are.
	it("fails on a row without a name instead of listing it", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({ data: [{ id: "p1", name: null }], error: null }),
		);

		const { result } = renderHook(
			() => useQuery(propertyQueries.deletedSelectOptions()),
			{ wrapper: createWrapper() },
		);
		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.error?.message).toContain("name");
	});

	// 66.4-22 review cycle 27: beside the active pickers' key, so a create
	// (which refreshes those) leaves it; property-invalidation.test.tsx holds
	// which writes reach it.
	it("sits beside the pickers' key, under the properties root", () => {
		const key = propertyQueries.deletedSelectOptions().queryKey;
		const pickers = propertyQueries.selectOptions().queryKey;
		const root = propertyQueries.all();
		expect(key.slice(0, root.length)).toEqual([...root]);
		expect(key.slice(0, pickers.length)).not.toEqual([...pickers]);
	});
});

describe("Utility Hooks", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
	});

	describe("usePropertyImages", () => {
		beforeEach(() => {
			const imageChain: Record<string, ReturnType<typeof vi.fn>> = {};
			imageChain.eq = mockEq;
			imageChain.order = mockOrder;
			imageChain.limit = mockLimit;

			mockSelect.mockReturnValue(imageChain);
			mockEq.mockReturnValue({ order: mockOrder });
			mockOrder.mockReturnValue({ limit: mockLimit });
			mockLimit.mockResolvedValue({
				data: [
					{
						id: "img-1",
						property_id: "prop-123",
						image_url: "http://example.com/img.jpg",
						display_order: 0,
					},
				],
				error: null,
			});

			mockStorageFrom.mockReturnValue({
				getPublicUrl: mockGetPublicUrl,
			});
			mockGetPublicUrl.mockReturnValue({
				data: { publicUrl: "https://cdn.example.com/img.jpg" },
			});
		});

		it("should not fetch when property_id is empty", () => {
			const { result } = renderHook(() => usePropertyImages(""), {
				wrapper: createWrapper(),
			});

			expect(result.current.isFetching).toBe(false);
		});

		it("should query property_images table when property_id is provided", async () => {
			mockFrom.mockReturnValue({ select: mockSelect });

			const { result } = renderHook(() => usePropertyImages("prop-123"), {
				wrapper: createWrapper(),
			});

			await waitFor(() => {
				expect(result.current.isSuccess || result.current.isError).toBe(true);
			});

			expect(mockFrom).toHaveBeenCalledWith("property_images");
		});
	});
});
