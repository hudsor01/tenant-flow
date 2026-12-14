/**
 * The queries keyed by one record opt out of the app's default
 * keepPreviousData once, in their factory (66.4-22 review cycle 35): each
 * reader had undone it on its own (`isPlaceholderData ? undefined : data`),
 * and a reader that forgot showed another record's rows.
 */
import {
	keepPreviousData,
	QueryClient,
	QueryObserver,
} from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/client", () => ({ createClient: () => ({}) }));

import { documentQueries } from "#hooks/api/query-keys/document-keys";
import { expenseRecurrenceQueries } from "#hooks/api/query-keys/expense-recurrence-keys";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { noPlaceholder } from "#lib/constants/query-config";

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";

describe("record-keyed queries show no other record's result", () => {
	it("each factory opts out of the placeholder", () => {
		for (const options of [
			documentQueries.list({ entityType: "property", entityId: A }),
			expenseRecurrenceQueries.bounds(A),
			unitQueries.byProperty(A),
			maintenanceQueries.expenses(A),
			maintenanceQueries.statusHistory(A),
		]) {
			expect(options.placeholderData).toBe(noPlaceholder);
		}
	});

	it("overrides the app's keepPreviousData when the record changes", () => {
		const client = new QueryClient({
			defaultOptions: {
				queries: { retry: false, placeholderData: keepPreviousData },
			},
		});
		client.setQueryData(maintenanceQueries.expenses(A).queryKey, []);
		const observer = new QueryObserver(client, {
			...maintenanceQueries.expenses(A),
			enabled: false,
		});
		const unsubscribe = observer.subscribe(() => {});
		expect(observer.getCurrentResult().data).toEqual([]);

		observer.setOptions({ ...maintenanceQueries.expenses(B), enabled: false });
		expect(observer.getCurrentResult().data).toBeUndefined();
		expect(observer.getCurrentResult().isPlaceholderData).toBe(false);

		// The app's default, for contrast: the last record's result stands in.
		const { placeholderData: _none, ...withDefault } =
			maintenanceQueries.expenses(A);
		observer.setOptions({ ...withDefault, enabled: false });
		observer.setOptions({
			...withDefault,
			queryKey: maintenanceQueries.expenses(B).queryKey,
			enabled: false,
		});
		expect(observer.getCurrentResult().isPlaceholderData).toBe(true);
		unsubscribe();
	});
});
