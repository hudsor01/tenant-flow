-- Rollback of 20261212160000_collection_rate_tracked_leases.sql: restores
-- 20261203010229's body, which counts every active lease as scheduled, and
-- its COMMENT ON FUNCTION verbatim.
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
  'Owner-scoped collection-rate KPI source (LEDGER-08, D-08): scheduled (Sum rent_amount of leases active in p_month), collected (Sum receipts in p_month), rate = collected / scheduled as a percentage (0-100), honest 0 when scheduled = 0. Single integer->numeric cast on rent_amount; no cents. p_month defaults to the first of the owner month, from p_today bounded by owner_local_day (66.3.1 DATE-01). Guards p_user_id = auth.uid() (42501). authenticated-executable.';
