/** A split receipt's documents (phase 77): read from every part, refreshed on every part. */
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { invalidateEntityDocuments } from "#components/documents/use-document-upload";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { documentQueries } from "../document-keys";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("documentQueries.list, shared", () => {
	it("reads the documents of every part, and of one record otherwise", async () => {
		const chain = createQueryChain({ data: [], count: 0 });
		mockFrom.mockReturnValue(chain);
		const client = new QueryClient();
		await client.query(
			documentQueries.list({
				entityType: "expense",
				entityId: A,
				sharedWith: [B, C],
			}),
		);
		expect(chain.in).toHaveBeenLastCalledWith("entity_id", [A, B, C]);
		await client.query(
			documentQueries.list({ entityType: "lease", entityId: A }),
		);
		expect(chain.in).toHaveBeenLastCalledWith("entity_id", [A]);
	});

	it("refreshes the other parts' lists with an upload, and no other property's", () => {
		const client = new QueryClient();
		const key = (entityType: "expense" | "property", entityId: string) =>
			documentQueries.list({ entityType, entityId }).queryKey;
		const other = documentQueries.list({
			entityType: "expense",
			entityId: B,
			sharedWith: [A],
		}).queryKey;
		for (const queryKey of [other, key("property", A), key("property", B)]) {
			client.setQueryData(queryKey, { rows: [], totalCount: 0 });
		}
		const stale = (queryKey: readonly unknown[]) =>
			client.getQueryState(queryKey)?.isInvalidated;

		invalidateEntityDocuments(client, { entityType: "expense", entityId: A });
		expect(stale(other)).toBe(true);
		expect(stale(key("property", A))).toBe(false);
		invalidateEntityDocuments(client, { entityType: "property", entityId: A });
		expect(stale(key("property", A))).toBe(true);
		expect(stale(key("property", B))).toBe(false);
	});
});
