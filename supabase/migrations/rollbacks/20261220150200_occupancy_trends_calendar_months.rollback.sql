-- Rollback of 20261220150200_occupancy_trends_calendar_months.sql:
-- production as it was before it (read 2026-12-20).
--
-- get_occupancy_trends_optimized: production's body, the text of
-- 20261203000405_owner_local_dates_analytics.sql (md5(prosrc)
-- f7700f1e4c0dc67b3248aa18cd7f085a), verbatim, with its grant. The revoke
-- names service_role too (that file's names public, anon and authenticated),
-- so the grant that follows rebuilds production's proacl text exactly,
-- {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}, as
-- the migration's does: the privileges are production's either way.
-- Production has no comment on the function, so the one the migration adds
-- is set back to null. The signature is unchanged, so CREATE OR REPLACE
-- keeps the ACL.
--
-- AFTER APPLYING (production, read-only): md5(prosrc) is
-- f7700f1e4c0dc67b3248aa18cd7f085a again, obj_description is null, and role
-- by role
--   select r, has_function_privilege(r, 'public.get_occupancy_trends_optimized(uuid,integer,date)', 'execute')
--   from unnest(array['public', 'anon', 'authenticated', 'service_role']) r;
--     public f, anon f, authenticated t, service_role t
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
      (v_today - (gs || ' months')::interval)::date AS month_date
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
      AND (l.end_date IS NULL OR l.end_date >= m.month_date)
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

comment on function public.get_occupancy_trends_optimized(uuid, integer, date) is null;
