/**
 * The database refuses to delete a property or unit whose lease is active or
 * out for signature (`refuse_delete_with_live_lease`), with a message that
 * names it and says what to do. That is an answer to the owner, not a fault:
 * it is shown as written and never reported.
 */

import type { PostgrestError } from "@supabase/supabase-js";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";

/** Throws a refused or failed delete of a property or unit. */
export function handleDeleteError(
	error: PostgrestError,
	domain: "properties" | "units",
): never {
	if (error.hint === "live_lease") {
		throw new ExpectedRefusalError(error.message);
	}
	handlePostgrestError(error, domain);
}
