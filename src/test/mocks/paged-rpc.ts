/**
 * `supabase.rpc` for a test whose code under test may page the result.
 *
 * get_property_performance_analytics pages itself (20261208125834):
 * fetchEveryPropertyPerformanceRow and the year-end export call it with
 * p_keyset, p_limit and, after the first page, p_after_property_id
 * (`readAllPages`). This wraps a mocked `rpc` so that a call with p_keyset
 * yields that page of what the mock returned, as the function would: the rows
 * whose property_id comes after the cursor, by property_id, at most p_limit.
 * A call without p_keyset yields what the mock returned. The mock still
 * records each call's name and arguments. A fixture of fewer rows than a page
 * is read in one call.
 */

type RpcResult = { data: unknown; error: unknown };

/** A keyset page of `result`: after the cursor, ordered, at most `limit`. */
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

/**
 * get_property_performance_analytics' answer to its keyset arguments: with
 * p_keyset, the rows after p_after_property_id (all when it is absent), by
 * property_id, at most p_limit (every row when it is absent). Without
 * p_keyset, the answer as it is.
 */
export function keysetAnswerTo(result: RpcResult, args: unknown): RpcResult {
	if (typeof args !== "object" || args === null) return result;
	if (Reflect.get(args, "p_keyset") !== true) return result;
	const after = Reflect.get(args, "p_after_property_id");
	const limit = Reflect.get(args, "p_limit");
	return keysetPage(result, {
		...(typeof after === "string"
			? { after: { column: "property_id", value: after } }
			: {}),
		order: "property_id",
		limit: typeof limit === "number" ? limit : Number.POSITIVE_INFINITY,
	});
}

export function pagedRpc(rpc: (...args: unknown[]) => unknown) {
	return async (...args: unknown[]) =>
		keysetAnswerTo(
			await (rpc(...args) as Promise<RpcResult> | RpcResult),
			args[1],
		);
}
