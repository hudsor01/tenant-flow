-- Collection rate over the leases that track rent (dashboard audit
-- 2026-12-12).
--
-- Before: get_collection_rate (20261203010229) summed `scheduled` from every
-- lease active in the month, and `collected` from rent_receipts. Receipts
-- exist only on leases that track rent (leases.ledger_start_date set), so
-- each untracked lease counted as wholly uncollected: an owner tracking one
-- of five leases, whose tracked tenant had paid $700 of $1,450, saw 9.1%
-- "Poor", and an owner tracking none saw "0% Poor" where the tile meant to
-- say "Start tracking rent" (that state keys on scheduled = 0).
--
-- After: `scheduled` counts a lease's rent for p_month only when the ledger
-- charges that month, by the rule generate_lease_rent_charges applies
-- (20261130025651, newest body 20261203010229): the month's due date is the
-- first of the month plus payment_day - 1, with payment_day clamped to the
-- month's last day, moved up to start_date when the lease starts later, and
-- the month is charged only when that due date is on or after
-- ledger_start_date (rent due before tracking began belongs in the opening
-- balance, not in a monthly charge). So a lease whose tracking starts on the
-- 15th with rent due the 1st adds nothing that month, and a lease with no
-- ledger_start_date adds nothing at all. `collected` and the rate formula are
-- unchanged, as are the signature, return columns, grants and the auth guard
-- (CREATE OR REPLACE keeps them). The dashboard's Scheduled Rent KPI
-- (get_dashboard_data_v2) still counts every active lease; the /reports strip
-- that reads this payload labels its figure "Due on tracked leases" so the
-- two are not read as one number.
--
-- Prod body check before applying (the repo's newest definition is
-- 20261203010229's):
--   select pg_get_functiondef('public.get_collection_rate(uuid,date,date)'::regprocedure);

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
