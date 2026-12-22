// Supabase Edge Function: send-maintenance-email
//
// Emails an owner when a maintenance request is added or its status changes.
// It replaces the n8n "TenantFlow Events" maintenance email, which had no
// branding, put the request's text into its HTML unescaped, and never read the
// owner's notification settings.
//
// Machine-invoked (verify_jwt=false): the maintenance_requests trigger
// notify_maintenance_email() posts one change through pg_net with
// `Bearer <app_config reminders.drain_secret>`. That is the database's copy of
// REMINDERS_INVOKE_SECRET, which send-lease-reminders checks too: both are
// owner emails this database asks for, so they share one secret, and changing
// it means changing both copies together. The compare is constant-time and
// comes before any client exists.
//
// The body names the request and the change; the owner, the address and the
// text are read here, never taken from the body. The owner email gate's
// suppression layers decide (_shared/owner-email-gate.ts, category
// "maintenance"), without its plan layer: every plan gets this email.
//
// One attempt per change: pg_net does not retry, and a failed send is captured
// by sendEmail. The in-app alert is written in SQL and never waits on this.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
	emailButton,
	emailHeading,
	emailNote,
	emailQuote,
	emailStrong,
	emailText,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { validateEnv } from "../_shared/env.ts";
import { errorResponse, logEvent } from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import {
	type MaintenanceEmailCopy,
	maintenanceEmailCopy,
	parseMaintenanceEvent,
} from "../_shared/maintenance-email-text.ts";
import { ownerEmailSuppression } from "../_shared/owner-email-gate.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";

interface RequestRow {
	id: string;
	title: string;
	description: string | null;
	priority: string;
	owner_user_id: string;
	units: {
		unit_number: string | null;
		owner_user_id: string;
		properties: { name: string | null; owner_user_id: string } | null;
	} | null;
}

export interface MaintenanceEmailDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

function json(req: Request, status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: getJsonHeaders(req),
	});
}

/** The email's HTML. Every value from the request is escaped on its way in. */
export function renderMaintenanceEmail(
	copy: MaintenanceEmailCopy,
	requestUrl: string,
): string {
	const body = [
		emailHeading(copy.heading),
		emailText(escapeHtml(copy.sentence)),
		...(copy.description ? [emailQuote(copy.description)] : []),
		emailText(`Priority: ${emailStrong(copy.priority)}`),
		emailButton(requestUrl, copy.ctaLabel),
		emailNote(escapeHtml(copy.note)),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: copy.sentence,
		title: copy.heading,
	});
}

/** Exported so a Deno test can drive it without a listener. */
export async function handleRequest(
	req: Request,
	deps: MaintenanceEmailDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
				"REMINDERS_INVOKE_SECRET",
			],
		});
		if (
			!timingSafeEqualStr(
				req.headers.get("Authorization") ?? "",
				`Bearer ${env["REMINDERS_INVOKE_SECRET"]}`,
			)
		) {
			return json(req, 401, { error: "unauthorized" });
		}

		const change = parseMaintenanceEvent(await req.json().catch(() => null));
		if (!change) return json(req, 400, { error: "invalid_request" });

		const supabase = (deps.createClient ?? createAdminClient)(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);
		const { data: request, error: requestError } = await supabase
			.from("maintenance_requests")
			.select(
				"id, title, description, priority, owner_user_id, units(unit_number, owner_user_id, properties(name, owner_user_id))",
			)
			.eq("id", change.requestId)
			.maybeSingle<RequestRow>();
		if (requestError) {
			return errorResponse(req, 500, requestError, {
				action: "maintenance_email_request",
			});
		}
		// Deleted before this ran: nothing to tell.
		if (!request) return json(req, 200, { ok: true, sent: false });

		const { data: owner, error: ownerError } = await supabase
			.from("users")
			.select("id, email")
			.eq("id", request.owner_user_id)
			.maybeSingle<{ id: string; email: string | null }>();
		if (ownerError) {
			return errorResponse(req, 500, ownerError, {
				action: "maintenance_email_owner",
			});
		}
		if (!owner?.email) return json(req, 200, { ok: true, sent: false });

		const decision = await ownerEmailSuppression(
			supabase,
			{ id: owner.id, email: owner.email },
			"maintenance",
		);
		if (decision !== "send") return json(req, 200, { ok: true, sent: false });

		// This client reads past RLS, so a request pointing at another owner's
		// unit would name that owner's property: the place is left out then.
		const ownerId = request.owner_user_id;
		const unit = request.units?.owner_user_id === ownerId ? request.units : null;
		const property =
			unit?.properties?.owner_user_id === ownerId ? unit.properties : null;

		const copy = maintenanceEmailCopy(change, {
			title: request.title,
			description: request.description,
			priority: request.priority,
			propertyName: property?.name ?? null,
			unitNumber: unit?.unit_number ?? null,
		});
		const appUrl = env["NEXT_PUBLIC_APP_URL"].replace(/\/$/, "");
		const result = await sendEmail({
			to: [owner.email],
			subject: copy.subject,
			html: renderMaintenanceEmail(copy, `${appUrl}/maintenance/${request.id}`),
			tags: [{ name: "category", value: "maintenance" }],
			idempotencyKey: `maintenance-${request.id}-${change.status}-${change.changedAtMs}`,
		});
		logEvent("send-maintenance-email complete", {
			request_id: request.id,
			event: change.event,
			sent: result.success,
		});
		return json(req, 200, { ok: true, sent: result.success });
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "send-maintenance-email" });
	}
}

if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
