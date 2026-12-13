// Export User Data Edge Function
// GDPR Article 20 data portability: authenticated landlords download all their
// personal data as JSON. Landlord-only mode: rent_due / rent_payments tables
// are gone; tenant-role export is gone (no tenant accounts exist).
//
// GET /functions/v1/export-user-data
// Headers: Authorization: Bearer <jwt>
// -> 200 JSON file with Content-Disposition: attachment header
// -> 401 { error: 'Authorization required' | 'Invalid token' }
// -> 405 Method Not Allowed (non-GET requests)

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { validateBearerAuth } from "../_shared/auth.ts";
import {
	getCorsHeaders,
	getJsonHeaders,
	handleCorsOptions,
} from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { errorResponse } from "../_shared/errors.ts";
import { readOwnerExportTables } from "../_shared/owner-data-export.ts";
import { readAllPages } from "../_shared/read-all-pages.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";

interface UserRecord {
	is_admin: boolean;
	full_name: string;
	email: string;
	first_name: string | null;
	last_name: string | null;
	phone: string | null;
	avatar_url: string | null;
	created_at: string | null;
	deletion_requested_at: string | null;
}

Deno.serve(async (req: Request) => {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	if (req.method !== "GET") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: getCorsHeaders(req),
		});
	}

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"SUPABASE_ANON_KEY",
			],
		});

		// JWT auth guard -- derive user identity from token
		const supabaseAuth = createClient(
			env["SUPABASE_URL"],
			env["SUPABASE_ANON_KEY"],
		);
		const auth = await validateBearerAuth(req, supabaseAuth);
		if ("error" in auth) {
			return new Response(JSON.stringify({ error: auth.error }), {
				status: auth.status,
				headers: getJsonHeaders(req),
			});
		}
		const { user } = auth;

		// Service role client -- bypasses RLS for complete data export
		const supabase = createAdminClient(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		const { data: userRecord, error: userError } = await supabase
			.from("users")
			.select(
				"is_admin, full_name, email, first_name, last_name, phone, avatar_url, created_at, deletion_requested_at",
			)
			.eq("id", user.id)
			.single();

		if (userError || !userRecord) {
			return errorResponse(req, 500, userError ?? new Error("User not found"), {
				action: "export_user_data_lookup",
			});
		}

		const typedUser = userRecord as UserRecord;

		const profile = {
			full_name: typedUser.full_name,
			email: typedUser.email,
			first_name: typedUser.first_name,
			last_name: typedUser.last_name,
			phone: typedUser.phone,
			avatar_url: typedUser.avatar_url,
			created_at: typedUser.created_at,
			is_admin: typedUser.is_admin,
			deletion_requested_at: typedUser.deletion_requested_at,
		};

		const exportData = await collectOwnerData(supabase, user.id, profile);

		const filename = `tenantflow-data-export-${new Date().toISOString().split("T")[0]}.json`;

		return new Response(JSON.stringify(exportData, null, 2), {
			status: 200,
			headers: {
				...getJsonHeaders(req),
				"Content-Disposition": `attachment; filename="${filename}"`,
			},
		});
	} catch (err) {
		return errorResponse(req, 500, err, { action: "export_user_data" });
	}
});

async function collectOwnerData(
	supabase: SupabaseClient,
	userId: string,
	profile: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	// Every row of each exported table (`OWNER_EXPORT_TABLES`: not the rent
	// ledger, inspections, vendors or rental applications, as the export copy
	// says), in keyset pages on id past max_rows; a failed page throws to the
	// handler's 500 (`readOwnerExportTables`).
	const tables = await readOwnerExportTables(
		readAllPages,
		async ({ table, columns, afterId, limit }) => {
			let query = supabase
				.from(table)
				.select(columns)
				.eq("owner_user_id", userId);
			if (afterId !== null) query = query.gt("id", afterId);
			return await query.order("id", { ascending: true }).limit(limit);
		},
	);

	return {
		exported_at: new Date().toISOString(),
		user_id: userId,
		profile,
		...tables,
	};
}
