-- =============================================================================
-- The e-sign usage meter reports the owner's real allowance (QA 2026-11-28 B-02)
-- =============================================================================
-- WHY. get_esign_usage_current_month() returned cap = 25 for every caller and
-- unlimited only for a Max slug, whatever the status. Settings > Billing read
-- it as "0 of 25 lease e-signs" for an owner with no plan, a Starter owner and
-- a canceled Max owner alike, while the send path (supabase/functions/_shared/
-- tier-gate.ts, GROWTH_AND_MAX_PLANS with an active or trialing status) refuses
-- every one of them. The meter claimed an allowance the product does not give.
--
-- WHAT. Same signature, volatility, security and ACL (CREATE OR REPLACE keeps
-- production's {postgres, authenticated} EXECUTE), body from production's as
-- 20261110123049_reconcile_public_functions_with_production.sql recorded it:
--   - Growth (its slug or either Growth price id) with status active or
--     trialing: cap 25, unlimited false (meter_esign_send's per-month cap).
--   - Max (max, tenantflow_max or either Max price id) with status active or
--     trialing: unlimited true. cap stays 25, the figure meter_esign_send
--     returns for Max too; the app ignores cap when unlimited is true.
--   - Anything else (no plan, Starter, or any plan whose status is not active
--     or trialing): cap 0, unlimited false -- the meter has nothing to count
--     against, and the app offers the upgrade instead of a progress bar.
-- active/trialing, not past_due: that is the paid-feature set
-- (_shared/tier-gate.ts), narrower than the proxy's admitted set. used is
-- counted as before.
-- =============================================================================

create or replace function public.get_esign_usage_current_month()
returns table(used integer, cap integer, unlimited boolean)
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_owner    uuid := (select auth.uid());
  v_plan     text;
  v_status   text;
  v_used     integer;
  v_cap      constant integer := 25;
  v_paid     boolean;
  v_growth   boolean;
  v_max      boolean;
begin
  if v_owner is null then
    raise exception 'not authenticated'
      using errcode = '42501';
  end if;

  select lower(coalesce(subscription_plan, '')), subscription_status
    into v_plan, v_status
  from public.users
  where id = v_owner;

  -- The paid-feature statuses (GROWTH_AND_MAX_PLANS in _shared/tier-gate.ts).
  v_paid   := coalesce(v_status in ('active', 'trialing'), false);
  v_growth := v_paid and v_plan in ('growth',
                'price_1tvtaip3wcr53sdoqnue1inv', 'price_1tvtamp3wcr53sdon4kufrvn');
  v_max    := v_paid and v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf');

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = v_owner
    and event_type = 'send'
    and created_at >= date_trunc('month', now());

  return query select
    v_used,
    case when v_growth or v_max then v_cap else 0 end,
    v_max;
end;
$function$;
