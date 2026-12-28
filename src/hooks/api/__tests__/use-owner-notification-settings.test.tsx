/**
 * Owner notification settings: the late-rent opt-out (Phase 66.5, D-14).
 *
 * `rent_late` is its own column so muting lease emails never mutes late-rent
 * emails, and the reverse. These tests pin the mapper's read of the column,
 * the no-row default (on, matching the column's DEFAULT true) and that the
 * update mutation writes `rent_late` and `leases` independently.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "#types/supabase";
import {
	mapDbRowToPreferences,
	ownerNotificationSettingsQueries,
} from "../query-keys/owner-notification-settings-keys";
import { useUpdateOwnerNotificationSettingsMutation } from "../use-owner-notification-settings";

type NotificationSettingsRow =
	Database["public"]["Tables"]["notification_settings"]["Row"];

const { mockFrom, mockGetCachedUser } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockGetCachedUser: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mockGetCachedUser,
}));

vi.mock("#lib/mutation-error-handler", () => ({
	handleMutationError: vi.fn(),
	handleMutationSuccess: vi.fn(),
}));

const OWNER_ID = "11111111-1111-4111-8111-111111111111";

function makeRow(
	overrides: Partial<NotificationSettingsRow> = {},
): NotificationSettingsRow {
	return {
		created_at: "2026-12-01T00:00:00Z",
		email: true,
		general: true,
		id: "22222222-2222-4222-8222-222222222222",
		in_app: true,
		leases: true,
		maintenance: true,
		push: true,
		rent_late: true,
		key_dates: true,
		monthly_summary: true,
		sms: false,
		updated_at: "2026-12-01T00:00:00Z",
		user_id: OWNER_ID,
		version: 1,
		...overrides,
	};
}

/** A PostgREST chain whose upsert records the row it was given. */
function settingsChain(result: {
	data: NotificationSettingsRow | null;
	error: null;
}) {
	const upsert = vi.fn();
	const chain = {
		select: vi.fn(() => chain),
		eq: vi.fn(() => chain),
		upsert: vi.fn((row: unknown, options: unknown) => {
			upsert(row, options);
			return chain;
		}),
		single: vi.fn(() => Promise.resolve(result)),
		maybeSingle: vi.fn(() => Promise.resolve(result)),
	};
	return { chain, upsert };
}

function createWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
			mutations: { retry: false },
		},
	});
	return function Wrapper({ children }: { children: ReactNode }) {
		return createElement(
			QueryClientProvider,
			{ client: queryClient },
			children,
		);
	};
}

describe("mapDbRowToPreferences: rent_late", () => {
	it("reads rent_late into categories.rentLate", () => {
		expect(
			mapDbRowToPreferences(makeRow({ rent_late: false })).categories.rentLate,
		).toBe(false);
		expect(
			mapDbRowToPreferences(makeRow({ rent_late: true })).categories.rentLate,
		).toBe(true);
	});

	it("keeps rent_late and leases apart", () => {
		const prefs = mapDbRowToPreferences(
			makeRow({ rent_late: false, leases: true }),
		);
		expect(prefs.categories.leases).toBe(true);
		expect(prefs.categories.rentLate).toBe(false);
	});
});

describe("ownerNotificationSettingsQueries.detail: no settings row", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetCachedUser.mockResolvedValue({ id: OWNER_ID });
	});

	it("defaults rentLate on, matching the column default", async () => {
		const { chain } = settingsChain({ data: null, error: null });
		mockFrom.mockReturnValue(chain);

		const queryFn = ownerNotificationSettingsQueries.detail().queryFn;
		if (typeof queryFn !== "function") throw new Error("queryFn missing");
		const prefs = await queryFn({
			queryKey: ownerNotificationSettingsQueries.detail().queryKey,
			signal: new AbortController().signal,
			meta: undefined,
			client: new QueryClient(),
		});

		expect(prefs.categories.rentLate).toBe(true);
	});
});

describe("useUpdateOwnerNotificationSettingsMutation: rent_late", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetCachedUser.mockResolvedValue({ id: OWNER_ID });
	});

	it("writes rent_late and no leases key when only rentLate changes", async () => {
		const { chain, upsert } = settingsChain({
			data: makeRow({ rent_late: false }),
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const { result } = renderHook(
			() => useUpdateOwnerNotificationSettingsMutation(),
			{ wrapper: createWrapper() },
		);

		await act(async () => {
			await result.current.mutateAsync({ categories: { rentLate: false } });
		});

		expect(mockFrom).toHaveBeenCalledWith("notification_settings");
		expect(upsert).toHaveBeenCalledTimes(1);
		const [row, options] = upsert.mock.calls[0] ?? [];
		expect(row).toMatchObject({ user_id: OWNER_ID, rent_late: false });
		expect(row).not.toHaveProperty("leases");
		expect(options).toEqual({ onConflict: "user_id" });
		await waitFor(() =>
			expect(result.current.data?.categories.rentLate).toBe(false),
		);
	});

	it("writes leases and no rent_late key when only leases changes", async () => {
		const { chain, upsert } = settingsChain({
			data: makeRow({ leases: false }),
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const { result } = renderHook(
			() => useUpdateOwnerNotificationSettingsMutation(),
			{ wrapper: createWrapper() },
		);

		await act(async () => {
			await result.current.mutateAsync({ categories: { leases: false } });
		});

		const [row] = upsert.mock.calls[0] ?? [];
		expect(row).toMatchObject({ user_id: OWNER_ID, leases: false });
		expect(row).not.toHaveProperty("rent_late");
	});

	it("shows the rentLate change optimistically before the write lands", async () => {
		let resolveWrite: (value: {
			data: NotificationSettingsRow;
			error: null;
		}) => void = () => {};
		const pending = new Promise<{
			data: NotificationSettingsRow;
			error: null;
		}>((resolve) => {
			resolveWrite = resolve;
		});
		const { chain } = settingsChain({ data: null, error: null });
		chain.single = vi.fn(() => pending);
		mockFrom.mockReturnValue(chain);

		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
				mutations: { retry: false },
			},
		});
		const key = ownerNotificationSettingsQueries.detail().queryKey;
		queryClient.setQueryData(key, mapDbRowToPreferences(makeRow()));

		const { result } = renderHook(
			() => useUpdateOwnerNotificationSettingsMutation(),
			{
				wrapper: ({ children }: { children: ReactNode }) =>
					createElement(QueryClientProvider, { client: queryClient }, children),
			},
		);

		act(() => {
			result.current.mutate({ categories: { rentLate: false } });
		});

		await waitFor(() =>
			expect(queryClient.getQueryData(key)?.categories.rentLate).toBe(false),
		);
		expect(queryClient.getQueryData(key)?.categories.leases).toBe(true);

		await act(async () => {
			resolveWrite({ data: makeRow({ rent_late: false }), error: null });
			await pending;
		});
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
	});
});

describe("key_dates", () => {
	it("is its own column, apart from leases and rent_late", () => {
		const { categories } = mapDbRowToPreferences(makeRow({ key_dates: false }));
		expect(categories).toMatchObject({
			keyDates: false,
			leases: true,
			rentLate: true,
		});
	});
});

describe("monthly_summary", () => {
	it("is its own column, apart from general", () => {
		const { categories } = mapDbRowToPreferences(
			makeRow({ monthly_summary: false }),
		);
		expect(categories).toMatchObject({ monthlySummary: false, general: true });
	});
});
