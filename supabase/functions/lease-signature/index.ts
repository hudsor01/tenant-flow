// Supabase Edge Function: lease-signature
// Owner-authenticated lease e-signature actions (replaces the DocuSeal function).
// JWT-authenticated via Bearer token. No third-party vendor: the owner signs
// in-app and the tenant signs via a single-use magic link emailed from here.
//
// Actions:
//   preview     — render the unsigned lease PDF (pdf-lib, no StirlingPDF)
//   send        — move draft -> pending_signature, issue a tenant signing token,
//                 email the tenant the /sign/<token> link
//   resend      — revoke the prior token, issue + email a fresh one
//   cancel      — revoke tokens and reset the lease to draft
//   sign-owner  — record the owner's in-app signature; finalize if both signed

import type { SupabaseClient } from "@supabase/supabase-js";
import { validateBearerAuth } from "../_shared/auth.ts";
import {
	getCorsHeaders,
	getJsonHeaders,
	handleCorsOptions,
} from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { errorResponse } from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import {
	emailButton,
	emailHeading,
	emailNote,
	emailQuote,
	emailStrong,
	emailText,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import {
	buildLeasePdfData,
	clientIp,
	clientUserAgent,
	EMAIL_RE,
	fetchLeaseSigningData,
	finalizeSignedLease,
	generateSigningToken,
} from "../_shared/lease-signing.ts";
import { renderLeasePdf } from "../_shared/lease-pdf.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import {
	checkTierEntitlement,
	ESIGN_PLANS,
} from "../_shared/tier-gate.ts";
import {
	ESIGN_PLAN_REQUIRED_MESSAGE,
	esignCapMessage,
} from "../_shared/tier-gate-decision.ts";

const TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Injectable dependencies so the metering/send branches can be driven by a
 * fake SupabaseClient in `deno test` without binding a real HTTP listener
 * (mirrors send-lease-reminders/index.ts DrainDeps).
 */
export interface LeaseSignatureDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

interface OwnedLease {
	id: string;
	owner_user_id: string;
	lease_status: string;
}

async function loadOwnedLease(
	supabase: ReturnType<typeof createAdminClient>,
	leaseId: string,
	userId: string,
): Promise<OwnedLease | null> {
	const { data, error } = await supabase
		.from("leases")
		.select("id, owner_user_id, lease_status")
		.eq("id", leaseId)
		.maybeSingle();
	if (error || !data || data.owner_user_id !== userId) return null;
	return data as OwnedLease;
}

function buildSigningEmail(params: {
	tenantName: string;
	ownerName: string;
	propertyLabel: string;
	signUrl: string;
	message?: string;
}): string {
	const message = params.message?.trim();
	const body = [
		emailHeading("Please sign your lease"),
		emailText(
			`${escapeHtml(params.ownerName)} has sent you a residential lease agreement for ${emailStrong(params.propertyLabel)} to review and sign.`,
		),
		message ? emailQuote(message) : "",
		emailButton(params.signUrl, "Review & Sign Lease"),
		emailNote(
			"This is a secure, single-use link tied to your email. It expires in 14 days. If you did not expect this, you can ignore this message.",
		),
	]
		.filter(Boolean)
		.join("\n");
	return wrapEmailLayout(body, {
		preheader: `${params.ownerName} sent you a lease to review and sign.`,
		title: "Please sign your lease",
	});
}

/** Core request handler. Exported so the unit test can drive it with a fake
 *  Request + injected client without binding a real HTTP listener. */
export async function handleRequest(
	req: Request,
	deps: LeaseSignatureDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
			],
		});
		const appUrl = env["NEXT_PUBLIC_APP_URL"].replace(/\/$/, "");
		const makeClient = deps.createClient ?? createAdminClient;
		const supabase = makeClient(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		const auth = await validateBearerAuth(req, supabase);
		if ("error" in auth) {
			return new Response(JSON.stringify({ error: auth.error }), {
				status: auth.status,
				headers: getJsonHeaders(req),
			});
		}
		const { user } = auth;

		const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
		const action = body.action as string;
		const leaseId = body.leaseId as string;

		if (!leaseId || typeof leaseId !== "string") {
			return new Response(JSON.stringify({ error: "leaseId is required" }), {
				status: 400,
				headers: getJsonHeaders(req),
			});
		}

		// The e-sign tier gate is a feature gate (not lease-specific), so it runs
		// BEFORE the ownership check on send — a non-entitled owner gets the
		// upgrade prompt regardless of which lease they targeted.
		if (action === "send") {
			const entitlementBlock = await checkTierEntitlement(
				req,
				supabase,
				user.id,
				{
					feature: "esign",
					upgrade_source: "esign_gate",
					entitled_plans: ESIGN_PLANS,
					plan_required_message: ESIGN_PLAN_REQUIRED_MESSAGE,
				},
			);
			if (entitlementBlock) return entitlementBlock;
		}

		const lease = await loadOwnedLease(supabase, leaseId, user.id);
		if (!lease) {
			return new Response(JSON.stringify({ error: "Forbidden" }), {
				status: 403,
				headers: getJsonHeaders(req),
			});
		}

		// ── preview ────────────────────────────────────────────────────────────
		if (action === "preview") {
			const record = await fetchLeaseSigningData(supabase, leaseId);
			if (!record) {
				return new Response(JSON.stringify({ error: "Lease not found" }), {
					status: 404,
					headers: getJsonHeaders(req),
				});
			}
			const bytes = await renderLeasePdf(
				buildLeasePdfData(record, { signed: false }),
			);
			return new Response(bytes, {
				status: 200,
				headers: {
					...getCorsHeaders(req),
					"Content-Type": "application/pdf",
					"Content-Disposition": `attachment; filename="lease-preview-${leaseId}.pdf"`,
					// PII-bearing lease PDF — never retained by any cache.
					"Cache-Control": "no-store",
				},
			});
		}

		// ── send ─────────────────────────────────────────────────────────────────
		if (action === "send") {
			// Per-owner cap on outbound signing emails (shared with resend) so an
			// authenticated owner can't loop send/resend to email-bomb a tenant
			// address or burn Resend quota.
			const limited = await rateLimit(req, {
				maxRequests: 10,
				windowMs: 60_000,
				prefix: "lease-esign-email",
				identifier: user.id,
			});
			if (limited) return limited;

			if (lease.lease_status !== "draft") {
				return new Response(
					JSON.stringify({
						error: "Only draft leases can be sent for signature",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			const missingFields = body.missingFields as
				| {
						immediate_family_members?: string;
						landlord_notice_address?: string;
				  }
				| undefined;
			const noticeAddress = missingFields?.landlord_notice_address?.trim() ?? "";
			if (!noticeAddress) {
				return new Response(
					JSON.stringify({ error: "Landlord notice address is required" }),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			const record = await fetchLeaseSigningData(supabase, leaseId);
			if (!record) {
				return new Response(JSON.stringify({ error: "Lease not found" }), {
					status: 404,
					headers: getJsonHeaders(req),
				});
			}
			if (!EMAIL_RE.test(record.tenantEmail)) {
				return new Response(
					JSON.stringify({
						error: "Tenant email is required to send for signature",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			// The database refuses this too (refuse_live_lease_on_deleted); asked
			// here so the owner reads why, before the send is counted.
			const { data: leaseUnit, error: unitError } = await supabase
				.from("leases")
				.select("units(status, properties(status))")
				.eq("id", leaseId)
				.maybeSingle();
			if (unitError) {
				return errorResponse(req, 500, unitError, { action: "send_unit" });
			}
			const unit = (
				leaseUnit as {
					units: {
						status: string | null;
						properties: { status: string | null } | null;
					} | null;
				} | null
			)?.units;
			if (
				unit?.status === "inactive" ||
				unit?.properties?.status === "inactive"
			) {
				return new Response(
					JSON.stringify({
						error:
							"The property or unit on this lease was deleted. Choose another unit first.",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			// METER-01: reserve one e-sign against the owner's monthly cap. Send only —
			// `resend` never meters (D-02). user.id is the confirmed owner
			// (loadOwnedLease validated owner_user_id === user.id). Placed up-front,
			// immediately BEFORE the draft -> pending_signature state change, so the
			// 6th Starter or 26th Growth send this calendar month is refused before any
			// lease work.
			// Max owners return unlimited=true and pass straight through. A rare later
			// email failure reverts the lease to draft (below) but leaves the reserved
			// event counted — an accepted conservative over-count, never a data trap.
			const { data: meterRows, error: meterErr } = await supabase.rpc(
				"meter_esign_send",
				{ p_owner: user.id, p_lease: leaseId },
			);
			if (meterErr) {
				return errorResponse(req, 500, meterErr, { action: "meter_esign" });
			}
			const meter = (
				meterRows as
					| Array<{
							allowed: boolean;
							used: number | null;
							cap: number;
							unlimited: boolean;
					  }>
					| null
			)?.[0];
			if (!meter) {
				return errorResponse(req, 500, new Error("meter_esign_send returned no row"), {
					action: "meter_esign",
				});
			}
			if (!meter.allowed) {
				// Over-cap block: a 402 carrying upgrade_url so the client wrapper can
				// surface an actionable Upgrade CTA (not a bare error toast).
				return new Response(
					JSON.stringify({
						error: esignCapMessage(meter.cap),
						upgrade_required: true,
						upgrade_url: "/billing/plans?source=esign_quota",
					}),
					{ status: 402, headers: getJsonHeaders(req) },
				);
			}

			// Persist the additional terms + move to pending_signature.
			const familyMembers =
				missingFields?.immediate_family_members?.trim() || null;
			const { error: updateError } = await supabase
				.from("leases")
				.update({
					landlord_notice_address: noticeAddress,
					immediate_family_members: familyMembers,
					lease_status: "pending_signature",
					sent_for_signature_at: new Date().toISOString(),
				})
				.eq("id", leaseId);
			if (updateError) {
				return errorResponse(req, 500, updateError, { action: "send_update" });
			}

			// Defensive: revoke any prior live tokens before issuing a fresh one.
			await supabase
				.from("lease_signing_tokens")
				.update({ revoked_at: new Date().toISOString() })
				.eq("lease_id", leaseId)
				.is("used_at", null)
				.is("revoked_at", null);

			// Revert the just-applied draft -> pending_signature transition so a
			// failed send never strands the lease in pending_signature with no
			// deliverable token (send is gated on 'draft', so it would otherwise be
			// unrecoverable via send).
			async function revertSendToDraft(): Promise<void> {
				await supabase
					.from("leases")
					.update({ lease_status: "draft", sent_for_signature_at: null })
					.eq("id", leaseId)
					.eq("lease_status", "pending_signature");
			}

			// Any throw after the draft -> pending_signature flip must revert it, so
			// the lease never strands in pending_signature (send is gated on draft).
			try {
				const { raw, hash } = await generateSigningToken();
				const { error: tokenError } = await supabase
					.from("lease_signing_tokens")
					.insert({
						lease_id: leaseId,
						tenant_email: record.tenantEmail,
						token_hash: hash,
						expires_at: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
						created_by: user.id,
					});
				if (tokenError) {
					await revertSendToDraft();
					return errorResponse(req, 500, tokenError, { action: "send_token" });
				}

				const message = (body.message as string | undefined)?.trim();
				const emailResult = await sendEmail({
					to: [record.tenantEmail],
					subject: "Please sign your lease agreement",
					html: buildSigningEmail({
						tenantName: record.tenantName,
						ownerName: record.ownerName,
						propertyLabel: record.propertyLabel,
						signUrl: `${appUrl}/sign/${raw}`,
						...(message ? { message } : {}),
					}),
					tags: [{ name: "type", value: "lease_signature" }],
				});
				if (!emailResult.success) {
					// Roll back: revoke the undelivered token and return to draft so the
					// owner can cleanly re-send.
					await supabase
						.from("lease_signing_tokens")
						.update({ revoked_at: new Date().toISOString() })
						.eq("token_hash", hash);
					await revertSendToDraft();
					return errorResponse(
						req,
						502,
						new Error("Failed to email the signing link"),
						{ action: "send_email" },
					);
				}

				return new Response(JSON.stringify({ success: true }), {
					status: 200,
					headers: getJsonHeaders(req),
				});
			} catch (sendErr) {
				await revertSendToDraft();
				throw sendErr;
			}
		}

		// ── resend ─────────────────────────────────────────────────────────────
		if (action === "resend") {
			// Same per-owner outbound-email cap as send (shared bucket).
			const limited = await rateLimit(req, {
				maxRequests: 10,
				windowMs: 60_000,
				prefix: "lease-esign-email",
				identifier: user.id,
			});
			if (limited) return limited;

			if (lease.lease_status !== "pending_signature") {
				return new Response(
					JSON.stringify({
						error: "Only leases pending signature can be resent",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}
			const record = await fetchLeaseSigningData(supabase, leaseId);
			if (!record || !EMAIL_RE.test(record.tenantEmail)) {
				return new Response(
					JSON.stringify({ error: "Tenant email is required to resend" }),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			await supabase
				.from("lease_signing_tokens")
				.update({ revoked_at: new Date().toISOString() })
				.eq("lease_id", leaseId)
				.is("used_at", null)
				.is("revoked_at", null);

			const { raw, hash } = await generateSigningToken();
			const { error: tokenError } = await supabase
				.from("lease_signing_tokens")
				.insert({
					lease_id: leaseId,
					tenant_email: record.tenantEmail,
					token_hash: hash,
					expires_at: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
					created_by: user.id,
				});
			if (tokenError) {
				return errorResponse(req, 500, tokenError, { action: "resend_token" });
			}

			const message = (body.message as string | undefined)?.trim();
			const emailResult = await sendEmail({
				to: [record.tenantEmail],
				subject: "Reminder: please sign your lease agreement",
				html: buildSigningEmail({
					tenantName: record.tenantName,
					ownerName: record.ownerName,
					propertyLabel: record.propertyLabel,
					signUrl: `${appUrl}/sign/${raw}`,
					...(message ? { message } : {}),
				}),
				tags: [{ name: "type", value: "lease_signature_resend" }],
			});
			if (!emailResult.success) {
				// Revoke the undelivered token (the lease correctly stays
				// pending_signature — it already was before this resend).
				await supabase
					.from("lease_signing_tokens")
					.update({ revoked_at: new Date().toISOString() })
					.eq("token_hash", hash);
				return errorResponse(
					req,
					502,
					new Error("Failed to email the signing link"),
					{ action: "resend_email" },
				);
			}

			return new Response(JSON.stringify({ success: true }), {
				status: 200,
				headers: getJsonHeaders(req),
			});
		}

		// ── cancel ─────────────────────────────────────────────────────────────
		if (action === "cancel") {
			// Only a lease still awaiting signature may be cancelled. Never allow an
			// already-active (legally executed) lease to be reset to draft — that
			// would destroy its signature audit trail. Active leases use terminate.
			if (lease.lease_status !== "pending_signature") {
				return new Response(
					JSON.stringify({
						error: "Only leases pending signature can be cancelled",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			await supabase
				.from("lease_signing_tokens")
				.update({ revoked_at: new Date().toISOString() })
				.eq("lease_id", leaseId)
				.is("used_at", null)
				.is("revoked_at", null);

			const { error: updateError } = await supabase
				.from("leases")
				.update({
					lease_status: "draft",
					sent_for_signature_at: null,
					owner_signed_at: null,
					owner_signature_ip: null,
					owner_signature_user_agent: null,
					owner_signature_method: null,
					owner_signature_consent_at: null,
					tenant_signed_at: null,
					tenant_signature_ip: null,
					tenant_signature_user_agent: null,
					tenant_signature_method: null,
					tenant_signature_name: null,
					tenant_signature_consent_at: null,
					signed_document_path: null,
					signed_document_hash: null,
				})
				.eq("id", leaseId);
			if (updateError) {
				return errorResponse(req, 500, updateError, { action: "cancel_reset" });
			}

			return new Response(JSON.stringify({ success: true }), {
				status: 200,
				headers: getJsonHeaders(req),
			});
		}

		// ── sign-owner ─────────────────────────────────────────────────────────
		if (action === "sign-owner") {
			// Enforce affirmative ESIGN consent server-side (mirrors the tenant
			// path), so the persisted owner_signature_consent_at is real.
			if (body.consent !== true) {
				return new Response(
					JSON.stringify({ error: "Consent is required to sign" }),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}
			// Only sign a lease that has been sent (pending_signature), so the
			// owner's signature is bound to the same finalized terms the tenant
			// signs — never a still-editable draft.
			if (lease.lease_status !== "pending_signature") {
				return new Response(
					JSON.stringify({
						error: "Lease must be sent for signature before signing",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			const { data: rpcRows, error: rpcError } = await supabase.rpc(
				"record_lease_signature",
				{
					p_lease_id: leaseId,
					p_signature_ip: clientIp(req),
					p_signature_user_agent: clientUserAgent(req),
					p_signed_at: new Date().toISOString(),
					p_method: "in_app",
				},
			);
			if (rpcError) {
				return errorResponse(req, 500, rpcError, { action: "sign_owner" });
			}

			const result = (rpcRows as Array<{
				success: boolean;
				both_signed: boolean;
				error_message: string | null;
			}> | null)?.[0];

			if (!result?.success) {
				// Already-signed is an idempotent no-op success.
				if (result?.error_message === "Owner has already signed this lease") {
					return new Response(JSON.stringify({ success: true }), {
						status: 200,
						headers: getJsonHeaders(req),
					});
				}
				return new Response(
					JSON.stringify({
						error: result?.error_message ?? "Failed to sign lease",
					}),
					{ status: 400, headers: getJsonHeaders(req) },
				);
			}

			if (result.both_signed) {
				await finalizeSignedLease(supabase, leaseId);
			}

			return new Response(JSON.stringify({ success: true }), {
				status: 200,
				headers: getJsonHeaders(req),
			});
		}

		// ── finalize ─────────────────────────────────────────────────────────────
		// Owner-triggerable, idempotent heal for a transient finalize failure
		// (render / upload / email) — no re-signing needed. finalizeSignedLease
		// internally no-ops unless the lease is fully signed and the PDF pointer or
		// the tenant email are still outstanding. Rate-limited per owner because it
		// renders a PDF.
		if (action === "finalize") {
			const limited = await rateLimit(req, {
				maxRequests: 30,
				windowMs: 60_000,
				prefix: "lease-esign-finalize",
				identifier: user.id,
			});
			if (limited) return limited;

			await finalizeSignedLease(supabase, leaseId);

			const { data: refreshed } = await supabase
				.from("leases")
				.select("signed_document_path")
				.eq("id", leaseId)
				.maybeSingle();

			return new Response(
				JSON.stringify({
					success: true,
					document_ready: !!refreshed?.signed_document_path,
				}),
				{ status: 200, headers: getJsonHeaders(req) },
			);
		}

		return new Response(JSON.stringify({ error: "Unknown action" }), {
			status: 400,
			headers: getJsonHeaders(req),
		});
	} catch (err) {
		return errorResponse(req, 500, err, { action: "lease-signature" });
	}
}

// The handler registers Deno.serve() as a module side-effect (like every edge fn
// in this repo). The unit test sets DENO_TEST_NO_SERVE=1 and dynamic-imports this
// module, driving handleRequest() directly — so no real listener binds during
// `deno test`. In prod the var is never set, so Deno.serve always runs.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
