-- Occupancy by calendar month (pre-campaign fix list, the sibling of P0-3,
-- 2026-12-20).
--
-- THE DEFECT. get_occupancy_trends_optimized (its production body is the
-- text of 20261203000405_owner_local_dates_analytics, md5(prosrc)
-- f7700f1e4c0dc67b3248aa18cd7f085a on 2026-12-20) has the rolling months
-- get_revenue_trends_optimized had before
-- 20261221013844_revenue_trends_calendar_months: month n ran from v_today
-- less n months to one month later and was labelled with the month it
-- starts in. On 2026-12-20 the row labelled 2026-11 covered Nov 20 to Dec
-- 19, so a lease starting Dec 1 marked its unit occupied in November: every
-- lease that starts on the 1st to the 19th of a month counted a month
-- early (one that starts on the 20th or later counted in its own month).
-- Its readers: the occupancy chart of /properties?tab=insights
-- (src/components/analytics/property-insights-section.tsx) and the
-- reports' occupancy metrics (report-analytics-keys.ts), which read only
-- the newest row, this month's, and so do not move.
--
-- THE RULE agrees with the Dashboard. The Dashboard counts occupancy by the
-- day, never by the month: its occupancy sparkline (get_dashboard_data_v2
-- time_series.occupancy_rate, the last 30 days) and its 30-day trend read
-- public.dashboard_lease_position on each day, and its monthly series, the
-- scheduled rent, reads that helper on each month's last day (on the
-- owner's day for this month), as get_revenue_trends_optimized now does.
-- So the months are the last p_months calendar months of the owner's day,
-- labelled by their first day; this month (offset 0) stays the stored
-- occupancy (units.status, the Dashboard tile's figure); and each past
-- month counts the counted units with a lease running on the month's last
-- day, in status active, ended, expired or terminated: the helper's rule
-- on that day, so each past month equals dashboard_lease_position(owner,
-- the month's last day).occupancy_rate, the Dashboard's figure for that
-- day. Rejected: the overlap rule on calendar months (a unit occupied for a
-- month if any lease overlapped it), which agrees with the Dashboard only
-- in a month in which no counted lease starts or ends, and counts a unit
-- vacated on a month's 2nd as let all month.
--
-- WHAT ELSE CHANGES. A unit whose lease ended before a month's last day
-- reads vacant that month. The rolling row read it occupied when the lease
-- ended on or after the run day's date in that month: on 2026-12-20, a
-- lease that ended on Oct 25 made its unit occupied in October, where one
-- that ended on Oct 19 did not. The counted units, the statuses, the keys
-- {month, occupancy_rate, total_units, occupied_units}, their order (month
-- DESC), the YYYY-MM labels and the rounding are unchanged.
--
-- SHAPE. Production's body with exactly two lines changed: month_date is
-- date_trunc('month', v_today) less n months, the month's first day (still
-- its label and its join key), and a lease must run to the month's last day
-- (end_date null or on or after it; start_date on or before it was already
-- the rule's other half). The guard, counted_units, unit_snapshot,
-- monthly_occupancy and the jsonb_agg are verbatim. The signature and
-- defaults, RETURNS jsonb, LANGUAGE plpgsql, VOLATILE, SECURITY DEFINER and
-- search_path are restated (CREATE OR REPLACE resets what it does not
-- restate). No DROP, which would grant PUBLIC again. The revoke names
-- public, anon, authenticated and service_role and the grant then adds
-- authenticated and service_role in that order, so the proacl reads
-- exactly production's
-- {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}.
-- Production has no comment on the function: THIS FILE ADDS ONE, and the
-- rollback sets it back to null.
--
-- BEFORE APPLYING (production, read-only):
--   select md5(prosrc), proacl from pg_proc where oid = 'public.get_occupancy_trends_optimized(uuid,integer,date)'::regprocedure;
--     f7700f1e4c0dc67b3248aa18cd7f085a
--     {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
--   select obj_description('public.get_occupancy_trends_optimized(uuid,integer,date)'::regprocedure, 'pg_proc');
--     null
--
-- AFTER APPLYING (production, read-only):
--   md5(prosrc) equals this file's text between the $function$ markers.
--   The privileges, role by role:
--   select r, has_function_privilege(r, 'public.get_occupancy_trends_optimized(uuid,integer,date)', 'execute')
--   from unnest(array['public', 'anon', 'authenticated', 'service_role']) r;
--     public f, anon f, authenticated t, service_role t (as before)
--   and the proacl text and obj_description as this file sets them.
--
-- ROLLBACK: rollbacks/20261221013925_occupancy_trends_calendar_months.rollback.sql
-- restores production's body, its grants and its null comment. It changes
-- no data or signature, so applying either file is instant and loses
-- nothing, and the frontend needs no order: the month axis reads the same
-- keys and YYYY-MM labels either way.
--
-- Pure ASCII.

create or replace function public.get_occupancy_trends_optimized(p_owner_id uuid, p_months integer default 12, p_today date default current_date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_result jsonb;
BEGIN
  IF p_owner_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  WITH
  -- ONE RULE (see the header): the units both sides of every rate count.
  counted_units AS (
    SELECT u.id, u.status
    FROM units u
    JOIN properties p ON p.id = u.property_id
    WHERE p.owner_user_id = p_owner_id
      AND p.status <> 'inactive'
      AND u.status <> 'inactive'
  ),
  unit_snapshot AS (
    SELECT
      COUNT(*)                                             AS total_units,
      COUNT(*) FILTER (WHERE cu.status = 'occupied')       AS occupied_units
    FROM counted_units cu
  ),
  months AS (
    SELECT
      gs AS month_offset,
      (date_trunc('month', v_today) - (gs || ' months')::interval)::date AS month_date
    FROM generate_series(0, p_months - 1) gs
  ),
  historical_occupancy AS (
    SELECT
      m.month_date,
      COUNT(DISTINCT l.unit_id) AS occupied_units
    FROM months m
    JOIN leases l ON
      l.lease_status IN ('active', 'ended', 'expired', 'terminated')
      AND l.start_date <= (m.month_date + interval '1 month' - interval '1 day')
      AND (l.end_date IS NULL OR l.end_date >= (m.month_date + interval '1 month' - interval '1 day'))
    JOIN counted_units cu ON cu.id = l.unit_id
    WHERE m.month_offset > 0
    GROUP BY m.month_date
  ),
  monthly_occupancy AS (
    SELECT
      m.month_date,
      TO_CHAR(m.month_date, 'YYYY-MM') AS month,
      CASE
        WHEN m.month_offset = 0 THEN us.occupied_units
        ELSE COALESCE(ho.occupied_units, 0)
      END AS occupied_units,
      us.total_units
    FROM months m
    CROSS JOIN unit_snapshot us
    LEFT JOIN historical_occupancy ho ON ho.month_date = m.month_date
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'month', mo.month,
        'occupancy_rate', CASE
          WHEN mo.total_units > 0
          THEN ROUND((mo.occupied_units::numeric / mo.total_units::numeric) * 100, 2)
          ELSE 0
        END,
        'total_units',    mo.total_units,
        'occupied_units', mo.occupied_units
      ) ORDER BY mo.month_date DESC
    ),
    '[]'::jsonb
  ) INTO v_result
  FROM monthly_occupancy mo;

  RETURN v_result;
END;
$function$;

revoke all on function public.get_occupancy_trends_optimized(uuid, integer, date) from public, anon, authenticated, service_role;
grant execute on function public.get_occupancy_trends_optimized(uuid, integer, date) to authenticated, service_role;

comment on function public.get_occupancy_trends_optimized(uuid, integer, date) is
  'Per-month occupancy trend (pre-campaign fix list, sibling of P0-3, 2026-12-20): the last p_months calendar months of the owner''s day, newest first, each labelled YYYY-MM by its first day. This month = the stored occupancy: the counted units whose units.status is occupied. Each past month = the counted units with a lease in status active/ended/expired/terminated running on the month''s last day, public.dashboard_lease_position''s rule on that day, so a past month equals its occupancy_rate there and a lease counts from the month it starts in. Counted units = the owner''s units not inactive on properties not inactive, on both sides of every rate. occupancy_rate = occupied over counted, percent, 2 decimals, 0 with no counted unit. p_today bounded by owner_local_day (66.3.1 DATE-01). SECURITY DEFINER, owner-guarded. Keys {month, occupancy_rate, total_units, occupied_units}.';
