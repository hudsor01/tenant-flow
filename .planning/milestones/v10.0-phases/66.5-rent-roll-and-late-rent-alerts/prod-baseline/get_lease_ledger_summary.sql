-- query: select pg_get_functiondef('public.get_lease_ledger_summary(uuid,date)'::regprocedure); select md5(prosrc), proacl from pg_proc where oid = 'public.get_lease_ledger_summary(uuid,date)'::regprocedure; select obj_description(..., 'pg_proc')
-- captured: 2026-12-14 16:23 CST (production bshjmbshupiibfiewpxb, Management API read-only endpoint)
-- md5(prosrc): ed073cce328349dc00927fe1475e7e46; proacl: {postgres=X/postgres,authenticated=X/postgres}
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

-- obj_description (comment on function) at capture time:
-- Owner-scoped derived summary for one lease (LEDGER-03): signed balance = Sum(charges) - Sum(receipts), split totals, and DERIVED late_count/late_amount: a charge is late once due_date + the lease grace_period_days is before the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-01). A charge that has been reversed is void and never counts as late (F1). CTEs are owner-scoped as well as lease-scoped (F2). Guards lease ownership (42501). authenticated-executable.
