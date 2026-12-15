-- Phase 66.5: one late-rent rule for the whole ledger (D-05, D-23, D-29).
--
-- 1. public.rent_charge_is_late holds the late rule once: a rent, late_fee or
--    manual_charge line that is not voided, whose due date plus the clamped
--    grace period is before the owner day, and that is not fully paid. The
--    ledger summary, the rent roll and the late-rent alert queue and claim
--    all call it, so the rule cannot drift between them (D-05). Its callers
--    are SECURITY DEFINER and run as postgres, so no role is granted EXECUTE.
-- 2. get_lease_ledger_summary is re-created from its production body
--    (pg_get_functiondef, md5(prosrc) ed073cce328349dc00927fe1475e7e46,
--    captured 2026-12-14) with the same signature, so its ACL survives. Only
--    the late_count and late_amount filters change: each calls the helper
--    instead of its inline copy of the rule. The grants and comment repeat.
-- 3. rent_receipts_insert compares the charge's lease with
--    rent_receipts.lease_id. Production reads c.lease_id = c.lease_id, which
--    is always true: the unqualified lease_id bound to rent_charges (D-29).
--    Every outer column in both subqueries is now qualified.
-- 4. notifications_notification_type_check keeps every live value in order
--    and adds rent_late, before anything calls
--    create_notification(..., 'rent_late', ...).
--
-- Rollback: rollbacks/20261215015149_rent_ledger_late_rule.rollback.sql.

create or replace function public.rent_charge_is_late(
  p_type text,
  p_is_voided boolean,
  p_due_date date,
  p_grace integer,
  p_amount numeric,
  p_paid numeric,
  p_today date
)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select p_type in ('rent', 'late_fee', 'manual_charge')
    and not p_is_voided
    and p_due_date + greatest(coalesce(p_grace, 0), 0) < p_today
    and p_amount > coalesce(p_paid, 0)
$function$;

comment on function public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date) is
  'The late-rent rule (Phase 66.5 D-05): a rent, late_fee or manual_charge line that is not voided (not a reversal and not reversed), whose due date plus the grace period (null or negative = 0) is before p_today, and whose amount exceeds what has been paid against it (null = 0). Callers: get_lease_ledger_summary, get_rent_roll, queue_rent_late_alerts, claim_rent_late_alerts. Not granted to any client role; callers are SECURITY DEFINER.';

revoke all on function public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_lease_ledger_summary(p_lease_id uuid, p_today date DEFAULT CURRENT_DATE)
 RETURNS TABLE(charges_total numeric, credits_total numeric, receipts_total numeric, balance numeric, late_count integer, late_amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_owner uuid := (select auth.uid());
  v_grace integer;
begin
  select greatest(coalesce(l.grace_period_days, 0), 0)
    into v_grace
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  return query
  with c as (
    select * from public.rent_charges
    where lease_id = p_lease_id and owner_user_id = v_owner
  ),
  r as (
    select * from public.rent_receipts
    where lease_id = p_lease_id and owner_user_id = v_owner
  )
  select
    coalesce(sum(c.amount) filter (where c.amount > 0), 0),
    coalesce(sum(c.amount) filter (where c.amount < 0), 0),
    coalesce((select sum(amount) from r), 0),
    coalesce(sum(c.amount), 0) - coalesce((select sum(amount) from r), 0),
    coalesce(count(*) filter (
      where public.rent_charge_is_late(
        c.type,
        (c.reverses_id is not null
          or exists (select 1 from c v where v.reverses_id = c.id)),
        c.due_date,
        v_grace,
        c.amount,
        (select sum(rr.amount) from r rr where rr.charge_id = c.id),
        v_today)
    )::int, 0),
    coalesce(sum(
      c.amount - coalesce(
        (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    ) filter (
      where public.rent_charge_is_late(
        c.type,
        (c.reverses_id is not null
          or exists (select 1 from c v where v.reverses_id = c.id)),
        c.due_date,
        v_grace,
        c.amount,
        (select sum(rr.amount) from r rr where rr.charge_id = c.id),
        v_today)
    ), 0)
  from c;
end;
$function$;

revoke all on function public.get_lease_ledger_summary(uuid, date) from public, anon, authenticated;
grant execute on function public.get_lease_ledger_summary(uuid, date) to authenticated;

comment on function public.get_lease_ledger_summary(uuid, date) is
  'Owner-scoped derived summary for one lease (LEDGER-03): signed balance = Sum(charges) - Sum(receipts), split totals, and DERIVED late_count/late_amount: a charge is late once due_date + the lease grace_period_days is before the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-01). A charge that has been reversed is void and never counts as late (F1). CTEs are owner-scoped as well as lease-scoped (F2). Guards lease ownership (42501). authenticated-executable.';

alter policy rent_receipts_insert on public.rent_receipts
  with check (
    owner_user_id = (select auth.uid())
    and exists (
      select 1 from public.leases l
      where l.id = rent_receipts.lease_id
        and l.owner_user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.rent_charges c
      where c.id = rent_receipts.charge_id
        and c.lease_id = rent_receipts.lease_id
        and c.owner_user_id = (select auth.uid())
    )
  );

alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type = any (array[
    'maintenance'::text,
    'lease'::text,
    'payment'::text,
    'system'::text,
    'lease_signed'::text,
    'lease_executed'::text,
    'lease_finalize_failed'::text,
    'maintenance_created'::text,
    'maintenance_status'::text,
    'lease_renewal_reminder'::text,
    'application_received'::text,
    'rent_late'::text
  ]));
