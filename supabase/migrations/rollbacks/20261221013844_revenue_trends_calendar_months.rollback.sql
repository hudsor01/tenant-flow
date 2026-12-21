-- Rollback of 20261221013844_revenue_trends_calendar_months.sql:
-- production as it was before it (read 2026-12-20).
--
-- get_revenue_trends_optimized: production's body and comment, the text of
-- 20261203000405_owner_local_dates_analytics.sql (md5(prosrc)
-- 3a5fbaaed0c390a20b5045aa92685ae0), verbatim, and its grant. The revoke
-- names service_role too (that file's names public, anon and authenticated),
-- so the grant that follows rebuilds production's proacl text exactly,
-- {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}, as
-- the migration's does: the privileges are production's either way.
-- dashboard_lease_position: production's comment as it was (read
-- 2026-12-20, md5 c9c544a3c7691fd17e12b8d4e4dd0f9e): the text of
-- 20261110123118_dashboard_trends_from_leases.sql except that it cites
-- 20261102200501, the version that file's occupancy migration had when it
-- was applied, where the repo text cites the renamed 20261110123126.
-- Signatures are unchanged, so CREATE OR REPLACE keeps both ACLs.
--
-- AFTER APPLYING (production, read-only): md5(prosrc) is
-- 3a5fbaaed0c390a20b5045aa92685ae0 again, and role by role
--   select r, has_function_privilege(r, 'public.get_revenue_trends_optimized(uuid,integer,date)', 'execute')
--   from unnest(array['public', 'anon', 'authenticated', 'service_role']) r;
--     public f, anon f, authenticated t, service_role t
--
-- Pure ASCII.

create or replace function public.get_revenue_trends_optimized(p_user_id uuid, p_months integer default 12, p_today date default current_date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_result jsonb;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied: cannot request data for another user';
  end if;
  with months as (
    select (v_today - (gs || ' months')::interval)::date as month_start,
      ((v_today - (gs || ' months')::interval) + interval '1 month' - interval '1 day')::date as month_end
    from generate_series(0, p_months - 1) gs
  ),
  monthly_expected as (
    select m.month_start, coalesce(sum(l.rent_amount), 0)::bigint as expected_revenue
    from months m left join leases l on l.owner_user_id = p_user_id
      and l.lease_status in ('active', 'ended', 'expired') and l.start_date <= m.month_end
      and (l.end_date is null or l.end_date >= m.month_start)
      and l.unit_id in (
        select u.id from units u join properties p on p.id = u.property_id
        where p.owner_user_id = p_user_id and p.status <> 'inactive'
      )
    group by m.month_start
  ),
  monthly_collected as (
    -- COLLECTED (NEW): Sum ledger receipts by calendar month for this owner.
    -- Keyed to the same 'YYYY-MM' string the month series emits so a receipt in
    -- month M lands on the same row as month M's scheduled figure. Dollars only.
    select to_char(date_trunc('month', rr.received_date), 'YYYY-MM') as month_key,
      coalesce(sum(rr.amount), 0)::numeric(10,2) as collected
    from rent_receipts rr
    where rr.owner_user_id = p_user_id
    group by to_char(date_trunc('month', rr.received_date), 'YYYY-MM')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month_start, 'YYYY-MM'),
    'revenue', coalesce(me.expected_revenue, 0),
    'collections', coalesce(mc.collected, 0),
    'outstanding', coalesce(me.expected_revenue, 0) - coalesce(mc.collected, 0)
  ) order by m.month_start desc), '[]'::jsonb) into v_result
  from months m
    left join monthly_expected me on me.month_start = m.month_start
    left join monthly_collected mc on mc.month_key = to_char(m.month_start, 'YYYY-MM');
  return v_result;
end;
$function$;

revoke all on function public.get_revenue_trends_optimized(uuid, integer, date) from public, anon, authenticated, service_role;
grant execute on function public.get_revenue_trends_optimized(uuid, integer, date) to authenticated, service_role;

comment on function public.get_revenue_trends_optimized(uuid, integer, date) is
  'Per-month revenue trend (LEDGER-07). revenue = SCHEDULED (Sum leases.rent_amount, calc unchanged); collections = COLLECTED (Sum rent_receipts.amount by month, filled from the ledger - no longer hardcoded 0); outstanding = scheduled - collected. Scheduled and collected are never summed. SECURITY DEFINER, owner-guarded. Keys stay {month, revenue, collections, outstanding} (RevenueTrendRow contract).';

comment on function public.dashboard_lease_position(uuid, date) is
  'Private helper of get_dashboard_stats and get_dashboard_data_v2: on p_on, over the counted units (the owner''s units not inactive on properties not inactive), the occupancy rate (counted units with a lease in status active/ended/expired/terminated running on p_on, over the counted units, percent, 2 decimals), the scheduled monthly rent (sum of those leases'' rent_amount) and the tenants (distinct primary tenants of those leases). The rule get_occupancy_trends_optimized applies to a month (20261102200501). No client role may execute it.';
