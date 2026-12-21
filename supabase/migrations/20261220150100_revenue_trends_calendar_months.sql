-- Analytics revenue by calendar month (pre-campaign fix P0-3, 2026-12-20).
--
-- THE DEFECT. Analytics Overview and Financial counted a lease's rent in the
-- month before it starts: on the demo account the Analytics 6-month
-- scheduled rent read $120,430 where the Dashboard's 6-month chart, over the
-- same leases, reads $101,300. The fix list's likely cause (a date-only
-- value parsed as UTC in the browser) does not apply: neither page parses a
-- date. The cause is this function (20261203000405_owner_local_dates_analytics,
-- its md5(prosrc) 3a5fbaaed0c390a20b5045aa92685ae0 in production on
-- 2026-12-20): its months were rolling windows that start on today's day of
-- the month (v_today - n months to one month later), each labelled with the
-- month it starts in. On 2026-12-20 the row labelled 2026-11 covered Nov 20
-- to Dec 19, so a lease starting Dec 1 counted in 2026-11: every lease that
-- starts on the 1st to the 19th of a month counted a month early (the shift
-- grows through the month and is gone on the 1st). The pattern dates from
-- 20260528231201_repair_analytics_rpcs.
--
-- THE RULE is the Dashboard's (get_dashboard_data_v2's monthly_revenue_6mo,
-- 20261110123118). The months are the last p_months calendar months of the
-- owner's day, and a month's revenue is public.dashboard_lease_position's
-- scheduled_rent on the month's last day, or on the owner's day for this
-- month: the rent of the leases running on that day, on units and
-- properties that are not soft-deleted, in status active, ended, expired or
-- terminated. On the demo account the newest six rows should then equal
-- the Dashboard's ($7,595 for July to $25,475 for December, $101,300), and
-- the twelve months of 2026 sum to $117,700; the acceptance checks both.
--
-- WHAT ELSE CHANGES, all inherited from the Dashboard's helper: a terminated
-- lease counts in the months it ran; a lease on a soft-deleted unit stops
-- counting (the helper reads today's units: there is no unit history); a
-- lease that ends before a month's last day is not that month's rent, and a
-- unit renewed mid-month counts once; this month counts the leases running
-- today, so a lease starting on the 28th counts from the 28th. Every reader
-- of the RPC moves together: the Analytics Overview chart and its totals,
-- the Financial chart, its Scheduled Net bars and its year-to-date Scheduled
-- Net card, the Executive Monthly Report's scheduled rent and the
-- /analytics/financial export. Collections (receipts by the calendar month
-- of received_date), the keys {month, revenue, collections, outstanding}
-- and their YYYY-MM labels are unchanged.
--
-- SHAPE. Production's body with exactly these edits: the two lines of the
-- months CTE start each month at date_trunc('month', v_today) and end it on
-- its last day, and monthly_expected's nine-line lease join becomes the
-- helper call. The guard, monthly_collected and the jsonb_agg are verbatim.
-- The signature, VOLATILE, SECURITY DEFINER and search_path are restated
-- (CREATE OR REPLACE resets what it does not restate); the helper is
-- SECURITY INVOKER with EXECUTE for postgres only, which this function, run
-- as its owner postgres, has. No DROP, which would grant PUBLIC again. The
-- revoke names service_role as well as public, anon and authenticated, and
-- the grant then adds authenticated and service_role in that order, so the
-- proacl reads exactly production's
-- {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}.
-- A revoke that left service_role's entry would keep it second and append
-- authenticated after it (Postgres changes an existing aclitem in place and
-- appends a new one at the end): the same privileges in another text. The
-- function's comment is replaced, and the helper's comment names its new
-- caller and, where it cited the overlap rule of 20261110123126, says that
-- get_occupancy_trends_optimized applies the helper's rule on each past
-- month's last day (migration occupancy_trends_calendar_months, applied with this file).
--
-- BEFORE APPLYING (production, read-only):
--   select md5(prosrc) from pg_proc where oid = 'public.get_revenue_trends_optimized(uuid,integer,date)'::regprocedure;
--     3a5fbaaed0c390a20b5045aa92685ae0
--   select md5(prosrc) from pg_proc where oid = 'public.dashboard_lease_position(uuid,date)'::regprocedure;
--     9fca3a3ab9a4096db74e33130376816c
--   select obj_description('public.get_revenue_trends_optimized(uuid,integer,date)'::regprocedure, 'pg_proc');
--   select obj_description('public.dashboard_lease_position(uuid,date)'::regprocedure, 'pg_proc');
--     each equal to the comment the rollback restores
--   select proacl from pg_proc where oid = 'public.get_revenue_trends_optimized(uuid,integer,date)'::regprocedure;
--     {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
--
-- AFTER APPLYING (production, read-only):
--   md5(prosrc) equals this file's text between the $function$ markers.
--   The privileges, role by role:
--   select r, has_function_privilege(r, 'public.get_revenue_trends_optimized(uuid,integer,date)', 'execute')
--   from unnest(array['public', 'anon', 'authenticated', 'service_role']) r;
--     public f, anon f, authenticated t, service_role t (as before)
--   and the proacl text as before, the value above.
--
-- ROLLBACK: rollbacks/20261220150100_revenue_trends_calendar_months.rollback.sql
-- restores production's body and both comments. It changes no data, ACL or
-- signature, so applying either file is instant and loses nothing.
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
    select (date_trunc('month', v_today) - (gs || ' months')::interval)::date as month_start,
      (date_trunc('month', v_today) - (gs || ' months')::interval + interval '1 month' - interval '1 day')::date as month_end
    from generate_series(0, p_months - 1) gs
  ),
  monthly_expected as (
    select m.month_start, pos.scheduled_rent as expected_revenue
    from months m
    cross join lateral public.dashboard_lease_position(p_user_id, least(m.month_end, v_today)) pos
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
  'Per-month revenue trend (LEDGER-07; fix list P0-3, 2026-12-20): the last p_months calendar months of the owner''s day, newest first, each labelled YYYY-MM. revenue = SCHEDULED: public.dashboard_lease_position''s scheduled_rent on the month''s last day, on the owner''s day for this month, the rule of get_dashboard_data_v2''s monthly_revenue_6mo, so a lease counts from the month it starts in; collections = COLLECTED (Sum rent_receipts.amount by calendar month of received_date); outstanding = scheduled - collected. Scheduled and collected are never summed. p_today bounded by owner_local_day (66.3.1 DATE-01). SECURITY DEFINER, owner-guarded. Keys stay {month, revenue, collections, outstanding} (RevenueTrendRow contract).';

comment on function public.dashboard_lease_position(uuid, date) is
  'Private helper of get_dashboard_stats, get_dashboard_data_v2 and get_revenue_trends_optimized: on p_on, over the counted units (the owner''s units not inactive on properties not inactive), the occupancy rate (counted units with a lease in status active/ended/expired/terminated running on p_on, over the counted units, percent, 2 decimals), the scheduled monthly rent (sum of those leases'' rent_amount) and the tenants (distinct primary tenants of those leases). get_occupancy_trends_optimized applies this rule on each past month''s last day (migration occupancy_trends_calendar_months, fix list P0-3). No client role may execute it.';
