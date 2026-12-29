/**
 * `supabase.from` for a test whose code under test reads the owner's deleted
 * property ids (fetchDeletedPropertyIds: `.from("properties").select("id")
 * .eq(...).eq(...)[.gt("id", cursor)].order("id").limit(n)`, keyset pages).
 * The page is `rows` after the cursor, by id, at most `n`, as PostgREST
 * answers it, so a read of fewer rows than a page ends in one call. Called
 * with no rows (the default `[]`), it is an owner who has deleted nothing.
 * It answers the deposit entries kept in a tax year the same way
 * (fetchDepositsKeptInYear, `.filter(...)` on `deposit_entries`): none unless
 * `keptDeposits` is given.
 */
import { keysetPage } from "./paged-rpc";

export function deletedPropertiesFrom(
	rows: readonly { id: string }[] = [],
	keptDeposits: readonly { id: string; amount: number }[] = [],
): (table: string) => unknown {
	return (table: string) => {
		if (table !== "properties" && table !== "deposit_entries") {
			throw new Error(`the code under test reads no table ${table}`);
		}
		const state: { after?: { column: string; value: string } } = {};
		const chain = {
			select: () => chain,
			eq: () => chain,
			filter: () => chain,
			gt: (column: string, value: string) => {
				state.after = { column, value };
				return chain;
			},
			order: () => chain,
			limit: (limit: number) =>
				Promise.resolve(
					keysetPage(
						{
							data: table === "properties" ? [...rows] : [...keptDeposits],
							error: null,
						},
						{ ...state, order: "id", limit },
					),
				),
		};
		return chain;
	};
}
