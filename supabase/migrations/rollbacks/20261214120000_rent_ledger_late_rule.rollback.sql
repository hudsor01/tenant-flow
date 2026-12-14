-- Rollback of 20261214120000_rent_ledger_late_rule.sql: the production state
-- captured 2026-12-14 (.planning/phases/66.5-rent-roll-and-late-rent-alerts/
-- prod-baseline/). The summary body is pg_get_functiondef verbatim
-- (md5(prosrc) ed073cce328349dc00927fe1475e7e46), the policy is pg_get_expr
-- verbatim (its always-true c.lease_id = c.lease_id included), and the CHECK
-- is the 11 live values. Re-adding the CHECK fails while any rent_late
-- notification exists; delete or retype those rows first. The helper is
-- dropped last, once the summary no longer calls it.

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
      where c.type in ('rent', 'late_fee', 'manual_charge')
        and c.reverses_id is null
        and not exists (select 1 from c v where v.reverses_id = c.id)
        and c.due_date + v_grace < v_today
        and c.amount > coalesce(
          (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    )::int, 0),
    coalesce(sum(
      c.amount - coalesce(
        (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    ) filter (
      where c.type in ('rent', 'late_fee', 'manual_charge')
        and c.reverses_id is null
        and not exists (select 1 from c v where v.reverses_id = c.id)
        and c.due_date + v_grace < v_today
        and c.amount > coalesce(
          (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    ), 0)
  from c;
end;
$function$;

revoke all on function public.get_lease_ledger_summary(uuid, date) from public, anon, authenticated;
grant execute on function public.get_lease_ledger_summary(uuid, date) to authenticated;

comment on function public.get_lease_ledger_summary(uuid, date) is
  'Owner-scoped derived summary for one lease (LEDGER-03): signed balance = Sum(charges) - Sum(receipts), split totals, and DERIVED late_count/late_amount: a charge is late once due_date + the lease grace_period_days is before the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-01). A charge that has been reversed is void and never counts as late (F1). CTEs are owner-scoped as well as lease-scoped (F2). Guards lease ownership (42501). authenticated-executable.';

alter policy rent_receipts_insert on public.rent_receipts
  with check ((owner_user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM leases l
  WHERE ((l.id = rent_receipts.lease_id) AND (l.owner_user_id = ( SELECT auth.uid() AS uid))))) AND (EXISTS ( SELECT 1
   FROM rent_charges c
  WHERE ((c.id = rent_receipts.charge_id) AND (c.lease_id = c.lease_id) AND (c.owner_user_id = ( SELECT auth.uid() AS uid))))));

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
    'application_received'::text
  ]));

drop function if exists public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date);
