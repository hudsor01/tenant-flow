/**
 * `supabase.rpc` for a test whose code under test may page the result.
 *
 * The real builder is awaitable and also takes `.gt()`, `.order()` and
 * `.limit()`: fetchEveryPropertyPerformanceRow reads
 * get_property_performance_analytics in keyset pages on property_id
 * (`readAllPages`). This wraps a mocked `rpc` so that awaiting the call as
 * is yields what the mock returned, and awaiting it after `.limit()` yields
 * that page of it, as PostgREST would: the rows whose `.gt()` column comes
 * after the cursor, ordered by the `.order()` column, at most `limit`. The
 * mock still records each call's name and arguments. A fixture of fewer rows
 * than a page is read in one call.
 */

type RpcResult = { data: unknown; error: unknown };

/** PostgREST's answer to a keyset page of `result`. */
export function keysetPage(
	result: RpcResult,
	page: {
		after?: { column: string; value: string };
		order?: string;
		limit: number;
	},
): RpcResult {
	if (result.error || !Array.isArray(result.data)) return result;
	const value = (row: unknown, column: string) =>
		typeof row === "object" && row !== null
			? String(Reflect.get(row, column) ?? "")
			: "";
	let rows: unknown[] = [...result.data];
	const { after, order } = page;
	if (after)
		rows = rows.filter((row) => value(row, after.column) > after.value);
	if (order) {
		rows.sort((a, b) => {
			const x = value(a, order);
			const y = value(b, order);
			return x === y ? 0 : x < y ? -1 : 1;
		});
	}
	return { ...result, data: rows.slice(0, page.limit) };
}

export function pagedRpc(rpc: (...args: unknown[]) => unknown) {
	return (...args: unknown[]) => {
		const result = Promise.resolve(rpc(...args) as RpcResult);
		const state: {
			after?: { column: string; value: string };
			order?: string;
		} = {};
		const builder = Object.assign(result, {
			gt: (column: string, value: string) => {
				state.after = { column, value };
				return builder;
			},
			order: (column: string) => {
				state.order = column;
				return builder;
			},
			limit: (limit: number) =>
				result.then((answer) => keysetPage(answer, { ...state, limit })),
		});
		return builder;
	};
}
