// Tier-entitlement helper for paid-feature gates.
//
// Usage:
//   const gate = await checkTierEntitlement(req, supabase, userId, {
//     feature: 'esign',
//     upgrade_source: 'esign_gate',
//     entitled_plans: GROWTH_AND_MAX_PLANS,
//   })
//   if (gate) return gate   // 402 Response — forward to caller
//
// Returns `null` when entitled. Returns a 402/500 Response when not entitled
// or when the lookup fails. On 402, writes one row to `public.gate_events`
// so admin analytics can count gate hits vs. resulting subscriptions.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders } from "./cors.ts";
import { captureWebhookError } from "./errors.ts";
import { tierGateRefusal } from "./tier-gate-decision.ts";

const ACTIVE_SUB_STATUSES: ReadonlySet<string> = new Set([
	"active",
	"trialing",
]);

// Live Tenant Flow price IDs + lookup-key fallbacks for Growth and Max.
// Exported so each feature gate can reuse when it requires Growth+ tier.
export const GROWTH_AND_MAX_PLANS: ReadonlySet<string> = new Set([
	"price_1TVTaIP3WCR53SdoqnUe1Inv",
	"price_1TVTaMP3WCR53SdoN4kufrVn", // Growth $49 / $490
	"price_1TVTaQP3WCR53Sdo22VAYfhp",
	"price_1TVTaUP3WCR53Sdo5mnmSAmF", // Max $149 / $1490
	// Lookup-key fallbacks
	"growth",
	"growth_monthly",
	"growth_annual",
	"max",
	"max_monthly",
	"max_annual",
]);

const STARTER_PLANS = [
	"price_1UrpahP3WCR53SdoLF4KEzF2",
	"price_1UrpaiP3WCR53SdoHN8pF03O", // Starter
	"price_1TVTaAP3WCR53SdoYMUZN7Vf",
	"price_1TVTaEP3WCR53Sdo7pbg6BCW", // Starter until 2026-12-28 ($19)
	"starter",
	"starter_monthly",
	"starter_annual",
] as const;

// Lease e-sign comes with every paid plan; meter_esign_send holds each plan's
// monthly count. A signup trial names no plan, so it is refused here.
export const ESIGN_PLANS: ReadonlySet<string> = new Set([
	...STARTER_PLANS,
	...GROWTH_AND_MAX_PLANS,
]);

export interface TierGateConfig {
	/** Feature key (e.g. 'esign', 'premium_reports'). Stored in gate_events. */
	feature: string;
	/**
	 * Source tag that flows through `/billing/plans?source=<x>` into
	 * Stripe Checkout session/subscription metadata. Used by admin analytics
	 * to attribute upgrades back to the gate that triggered them.
	 * Must match `^[a-z_]+$`, <= 64 chars.
	 */
	upgrade_source: string;
	/** Set of Stripe price IDs or lookup_keys that count as entitled. */
	entitled_plans: ReadonlySet<string>;
	/** What an owner without an entitled plan reads; Growth-or-Max wording if left out. */
	plan_required_message?: string;
}

export async function checkTierEntitlement(
	req: Request,
	supabase: SupabaseClient,
	userId: string,
	config: TierGateConfig,
): Promise<Response | null> {
	const jsonHeaders = getJsonHeaders(req);

	const { data: ownerSub, error: subErr } = await supabase
		.from("users")
		.select("subscription_status, subscription_plan")
		.eq("id", userId)
		.single();

	if (subErr) {
		captureWebhookError(subErr, {
			message: `Tier-gate subscription lookup failed (${config.feature})`,
			user_id: userId,
		});
		return new Response(
			JSON.stringify({ error: "Unable to verify subscription" }),
			{ status: 500, headers: jsonHeaders },
		);
	}

	const ownerStatus = (ownerSub?.subscription_status as string | null) ?? null;
	const ownerPlan = (ownerSub?.subscription_plan as string | null) ?? null;
	const hasActiveSub = !!ownerStatus && ACTIVE_SUB_STATUSES.has(ownerStatus);
	const onEntitledPlan = !!ownerPlan && config.entitled_plans.has(ownerPlan);

	// An owner on Growth or Max whose subscription is not active (past due, in
	// the app) is refused with Billing Settings, not "upgrade" to a plan they
	// have (`tier-gate-decision.ts`, 66.2-39 fix round 4, Part 8n).
	const refusal = tierGateRefusal({
		onEntitledPlan,
		hasActiveSub,
		status: ownerStatus,
		upgradeSource: config.upgrade_source,
		planRequiredMessage: config.plan_required_message,
	});
	if (refusal === null) return null;

	// Record the gate hit for admin analytics. We fire-and-forget (don't await)
	// so the 402 response returns as fast as possible, but the Deno Edge runtime
	// hibernates the isolate as soon as the response promise resolves — without
	// `EdgeRuntime.waitUntil(...)` the INSERT promise is dropped and no row
	// ever lands in public.gate_events. Verified empirically: 0 rows after 24h+
	// of Phase 45 being live. Same issue would have silently dropped every
	// Phase 46 gate hit.
	//
	// Reference: https://supabase.com/docs/guides/functions/background-tasks
	//
	// An async function, so waitUntil gets the Promise its contract names: the
	// query builder's own `.then()` is typed PromiseLike, which is not one.
	const recordGateHit = async (): Promise<void> => {
		const { error } = await supabase.from("gate_events").insert({
			user_id: userId,
			feature: config.feature,
			current_plan: ownerPlan,
			current_status: ownerStatus,
		});
		if (error) {
			captureWebhookError(error, {
				message: `gate_events insert failed (${config.feature})`,
				user_id: userId,
			});
		}
	};
	const insertPromise = recordGateHit();

	// EdgeRuntime is a Deno Edge runtime global. In the local `deno test`
	// harness or a non-Edge runtime it may be undefined, so we feature-detect.
	const edgeRuntime = (
		globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }
	).EdgeRuntime;
	if (edgeRuntime?.waitUntil) {
		edgeRuntime.waitUntil(insertPromise);
	} else {
		// Non-Edge runtime fallback: awaiting the insert is safe because the
		// response latency penalty is irrelevant outside of production traffic.
		await insertPromise;
	}

	return new Response(
		JSON.stringify({
			...refusal,
			current_plan: ownerPlan,
			current_status: ownerStatus,
		}),
		{ status: 402, headers: jsonHeaders },
	);
}
