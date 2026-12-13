-- Rollback of 20261213164542_collection_rate_tracking_month.sql: restores
-- get_collection_rate's body and comment from
-- 20261213164253_collection_rate_tracked_leases.sql.

create or replace function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)
returns TABLE(scheduled numeric, collected numeric, rate numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_pct constant numeric := 100;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  p_month := coalesce(p_month, date_trunc('month', v_today)::date);

  return query
  with sched as (
    select coalesce(sum(l.rent_amount), 0)::numeric(10,2) as s
    from public.leases l
    where l.owner_user_id = p_user_id
      and l.lease_status in ('active', 'ended', 'expired', 'terminated')
      and l.start_date <= (p_month + interval '1 month' - interval '1 day')::date
      and (l.end_date is null or l.end_date >= p_month)
      and l.ledger_start_date is not null
      and greatest(
        p_month + (
          least(
            l.payment_day,
            extract(day from (p_month + interval '1 month' - interval '1 day'))::int
          ) - 1
        ),
        l.start_date
      ) >= l.ledger_start_date
  ),
  coll as (
    select coalesce(sum(rr.amount), 0)::numeric(10,2) as c
    from public.rent_receipts rr
    where rr.owner_user_id = p_user_id
      and rr.received_date >= p_month
      and rr.received_date < (p_month + interval '1 month')::date
  )
  select
    sched.s,
    coll.c,
    case when sched.s > 0 then round(coll.c / sched.s * v_pct, 1) else 0 end
  from sched, coll;
end;
$function$;

comment on function public.get_collection_rate(uuid, date, date) is
  'Owner-scoped collection-rate KPI source (LEDGER-08, D-08; 2026-12-12 audit): scheduled (Sum rent_amount of leases active in p_month that the ledger charges for p_month, by generate_lease_rent_charges''s rule: due date = greatest(first of the month + least(payment_day, days in the month) - 1, start_date), charged only when that due date >= ledger_start_date; leases without ledger_start_date count nothing), collected (Sum of receipts received in p_month against any charge, whatever its type or period, so it can exceed scheduled), rate = round(collected / scheduled * 100, 1), which can exceed 100, honest 0 when scheduled = 0. Single integer->numeric cast on rent_amount; no cents. p_month defaults to the first of the owner month, from p_today bounded by owner_local_day (66.3.1 DATE-01). Guards p_user_id = auth.uid() (42501). authenticated-executable.';
