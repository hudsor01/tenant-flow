CREATE OR REPLACE FUNCTION public.get_collection_rate(p_user_id uuid, p_month date DEFAULT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date)
 RETURNS TABLE(scheduled numeric, collected numeric, rate numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pct constant numeric := 100;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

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
$function$
