import type { PostgrestError } from "@supabase/supabase-js";
import { handlePostgrestError } from "#lib/postgrest-error-handler";

const PAGE_SIZE = 1000;

/** Every row of a select, a page at a time: PostgREST caps one at 1000. */
export async function allRows<T>(
	domain: string,
	page: (
		from: number,
		to: number,
	) => PromiseLike<{
		data: T[] | null;
		error: PostgrestError | null;
	}>,
): Promise<T[]> {
	const collected: T[] = [];
	for (let from = 0; ; from += PAGE_SIZE) {
		const { data, error } = await page(from, from + PAGE_SIZE - 1);
		if (error) handlePostgrestError(error, domain);
		collected.push(...(data ?? []));
		if ((data ?? []).length < PAGE_SIZE) return collected;
	}
}
