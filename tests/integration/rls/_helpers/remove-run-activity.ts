import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Deletes the activity a test owner's run wrote.
 *
 * Triggers write an `activity` row for every property, lease, document and
 * maintenance request a test creates, and deleting the record leaves its
 * activity. Nothing removed those: 141 rows a run, 81,000 by 2026-12-30.
 *
 * `client` is signed in as the test owner, so RLS limits this to their own
 * rows. It counts what is left, because a delete RLS filters out reports
 * success.
 */
export async function removeRunActivity(
	client: SupabaseClient,
	ownerId: string,
	since: Date,
): Promise<void> {
	const from = since.toISOString();
	const { error } = await client
		.from("activity")
		.delete()
		.eq("user_id", ownerId)
		.gte("created_at", from);
	if (error) throw new Error(`removeRunActivity: ${error.message}`);

	const { count, error: countError } = await client
		.from("activity")
		.select("id", { count: "exact", head: true })
		.eq("user_id", ownerId)
		.gte("created_at", from);
	if (countError) throw new Error(`removeRunActivity: ${countError.message}`);
	if (count !== 0) {
		throw new Error(`removeRunActivity: ${count} activity rows were left`);
	}
}
