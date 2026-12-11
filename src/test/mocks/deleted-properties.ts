/**
 * `supabase.from` for a test whose code under test reads the owner's deleted
 * property ids (fetchDeletedPropertyIds: `.from("properties").select("id")
 * .eq(...).eq(...)[.gt("id", cursor)].order("id").limit(n)`, keyset pages).
 * The page is `rows` after the cursor, by id, at most `n`, as PostgREST
 * answers it, so a read of fewer rows than a page ends in one call. Called
 * with no rows (the default `[]`), it is an owner who has deleted nothing.
 */
import { keysetPage } from "./paged-rpc";

export function deletedPropertiesFrom(
	rows: readonly { id: string }[] = [],
): (table: string) => unknown {
	return (table: string) => {
		if (table !== "properties") {
			throw new Error(`the code under test reads no table ${table}`);
		}
		const state: { after?: { column: string; value: string } } = {};
		const chain = {
			select: () => chain,
			eq: () => chain,
			gt: (column: string, value: string) => {
				state.after = { column, value };
				return chain;
			},
			order: () => chain,
			limit: (limit: number) =>
				Promise.resolve(
					keysetPage(
						{ data: [...rows], error: null },
						{ ...state, order: "id", limit },
					),
				),
		};
		return chain;
	};
}
