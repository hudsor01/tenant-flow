// Signup Email Status: did the confirmation email just sent come back?
//
// The "check your email" page asks this for a few minutes after a sign-up, so
// a mistyped address is said on the page instead of leaving the visitor to
// wait for an email that cannot arrive.
//
// Unauthenticated by design: the visitor has no session until they confirm.
// The account id is the capability: a random UUID Supabase Auth returned to the
// browser that signed up. The answer is one boolean, and it is false for a
// confirmed, unknown or malformed-looking account alike, so it tells nobody
// whether an address has an account. Rate limited per IP, fail-CLOSED.
//
// POST { user_id }
// -> 200 { bounced: boolean }
// -> 400 { error: 'Invalid request' }
// -> 429 { error: 'Too many requests' }
// -> 500 { error: 'An error occurred' }

import type { SupabaseClient } from "@supabase/supabase-js";
import {
	getCorsHeaders,
	getJsonHeaders,
	handleCorsOptions,
} from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { errorResponse } from "../_shared/errors.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** The body is one id; anything bigger is not this request. */
const MAX_BODY_BYTES = 256;

export interface SignupEmailStatusDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
	limit?: typeof rateLimit;
}

function readUserId(text: string): string | null {
	if (text.length > MAX_BODY_BYTES) return null;
	try {
		const body: unknown = JSON.parse(text);
		if (typeof body !== "object" || body === null) return null;
		const id = (body as Record<string, unknown>)["user_id"];
		return typeof id === "string" && UUID.test(id) ? id : null;
	} catch {
		return null;
	}
}

/** Exported so a Deno test can drive it without a listener. */
export async function handleRequest(
	req: Request,
	deps: SignupEmailStatusDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	if (req.method !== "POST") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: getCorsHeaders(req),
		});
	}

	const rateLimited = await (deps.limit ?? rateLimit)(req, {
		maxRequests: 30,
		windowMs: 60_000,
		prefix: "signup-email-status",
	});
	if (rateLimited) return rateLimited;

	try {
		const env = validateEnv({
			required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
			// Read directly by _shared/errors.ts and _shared/rate-limit.ts.
			optional: [
				"NEXT_PUBLIC_APP_URL",
				"SENTRY_DSN",
				"CLIENT_IP_FORWARD_SECRET",
			],
		});
		const userId = readUserId(await req.text());
		if (!userId) {
			return new Response(JSON.stringify({ error: "Invalid request" }), {
				status: 400,
				headers: getJsonHeaders(req),
			});
		}
		const supabase = (deps.createClient ?? createAdminClient)(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);
		const { data, error } = await supabase.rpc("signup_email_bounced", {
			p_user_id: userId,
		});
		if (error) throw new Error(`signup_email_bounced: ${error.message}`);
		return new Response(JSON.stringify({ bounced: data === true }), {
			status: 200,
			headers: getJsonHeaders(req),
		});
	} catch (err) {
		return errorResponse(req, 500, err, { action: "signup_email_status" });
	}
}

if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
