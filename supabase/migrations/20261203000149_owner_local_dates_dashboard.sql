-- Owner-local dates, dashboard family (phase 66.3.1, DATE-01 / DATE-03).
--
-- The owner's "today" is the owner's calendar day, not the database's. The
-- database runs in UTC, so from 18:00 CST (19:00 CDT) until midnight
-- current_date is already tomorrow for a Central owner, and every figure
-- bounded by "today" (expiring soon, the 30-day trends, the 6-month series,
-- the window strings) was a day ahead.
--
-- The browser sends its local calendar day as p_today. Each owner RPC here
-- gains p_today date default current_date as its LAST parameter, so the
-- deployed client, which omits it, keeps working (the default is today's UTC
-- behaviour) between this migration and the Vercel deploy that starts sending
-- it. The old identity is dropped in the same file: two overloads f(uuid) and
-- f(uuid, date default ...) make a named call f(p_user_id := ...) ambiguous
-- (42725), and PostgREST does not serve overloads that differ only that way.
--
-- DROP + CREATE gives each function a new OID whose EXECUTE is granted to
-- PUBLIC. For anon, p_user_id != (select auth.uid()) is NULL and IF treats it
-- as false, so the identity guard would pass and any visitor holding a UUID
-- could read an owner's figures. Every function is therefore revoked from
-- public, anon and authenticated, then granted exactly its production set
-- (authenticated, service_role for every function here).
--
-- Bodies are production's pg_get_functiondef of 2026-12-01 (md5-checked
-- baselines) with only the day edits: one declared v_today, read through
-- public.owner_local_day(p_today), replaces every owner-day current_date,
-- CURRENT_DATE and now(). Everything else, the identity guard included, is
-- verbatim.
--
-- public.owner_local_day bounds the client's day: every real timezone is
-- within one day of UTC, so a p_today more than one day from the UTC day
-- (a wrong device clock, or NULL) falls back to the UTC day.
--
-- Documented residuals:
-- * Comparisons between a timestamptz column and the day still cut at UTC
--   midnight of that day (t.created_at >= date_trunc('month', v_today),
--   date(completed_at) = v_today, created_at <= v_today - interval '30 days').
--   newThisMonth and completedToday are rendered by no screen; the 30-day
--   maintenance-trend boundary can be up to 6 hours off for a Central owner.
--   A per-request timezone argument would remove this; it is deferred.
-- * get_lease_stats: "expiring soon" was end_date <= now() + 30 days and
--   end_date >= now(), a date compared with a timestamptz, which excluded a
--   lease ending today. It is now end_date between v_today and v_today + 30,
--   so a lease ending today counts as expiring soon.
-- * get_dashboard_time_series, get_lease_stats and calculate_monthly_metrics
--   have no app caller. They take p_today anyway, so that no owner RPC reads
--   the UTC day for the owner's day.
--
-- DROP removes production's COMMENT ON FUNCTION, so each function that had
-- one is re-commented on its new identity with production's text, verbatim.

-- The owner's day, bounded. Every caller is a SECURITY DEFINER owner RPC,
-- which runs as postgres, so no client role needs EXECUTE: it is revoked from
-- everyone and granted to no one. One definition, so the clamp has one place
-- the replay can test.
create function public.owner_local_day(p_today date)
returns date
language sql
stable
set search_path = ''
as $$
  select case when p_today between current_date - 1 and current_date + 1 then p_today else current_date end
$$;

revoke all on function public.owner_local_day(date) from public, anon, authenticated;

drop function if exists public.get_dashboard_data_v2(uuid);

create function public.get_dashboard_data_v2(p_user_id uuid, p_today date default current_date)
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

  with
  owner_properties as (
    select id, name, address_line1, property_type
    from properties
    where owner_user_id = p_user_id
      and status != 'inactive'
  ),

  all_units as (
    select u.id, u.property_id, u.status, u.rent_amount
    from units u
    where u.property_id in (select id from owner_properties)
      and u.status <> 'inactive'
  ),

  all_leases as (
    select l.id, l.unit_id, l.primary_tenant_id, l.rent_amount,
           l.start_date, l.end_date, l.lease_status
    from leases l
    join all_units au on au.id = l.unit_id
    where l.owner_user_id = p_user_id
      and l.lease_status <> 'inactive'
  ),

  active_leases as (
    select * from all_leases where lease_status = 'active'
  ),

  all_maintenance as (
    select id, status, priority, created_at, completed_at
    from maintenance_requests
    where owner_user_id = p_user_id
  ),

  unit_agg as (
    select
      count(*)::int                                          as total_units,
      count(*) filter (where status = 'occupied')::int       as occupied_units,
      count(*) filter (where status = 'available')::int      as vacant_units,
      count(*) filter (where status = 'maintenance')::int    as maintenance_units,
      coalesce(avg(rent_amount), 0)                          as avg_rent,
      coalesce(sum(rent_amount), 0)                          as total_potential_rent,
      coalesce(sum(rent_amount) filter (where status = 'occupied'), 0) as total_actual_rent
    from all_units
  ),

  property_unit_counts as (
    select
      property_id,
      count(*) filter (where status = 'occupied')::int as occ,
      count(*)::int as tot
    from all_units
    group by property_id
  ),

  property_agg as (
    select
      count(op.id)::int as total_props,
      count(*) filter (where coalesce(puc.occ, 0) > 0)::int as occupied_props,
      count(*) filter (where coalesce(puc.occ, 0) = 0)::int as vacant_props,
      coalesce(
        round(
          (sum(coalesce(puc.occ, 0))::decimal /
           nullif(sum(coalesce(puc.tot, 0))::decimal, 0)) * 100, 2),
        0
      ) as occupancy_rate
    from owner_properties op
    left join property_unit_counts puc on puc.property_id = op.id
  ),

  lease_agg as (
    select
      (select count(*)::int from all_leases)                            as total_leases,
      count(*)::int                                                     as active_leases_count,
      (select count(*)::int from all_leases
       where lease_status in ('ended', 'terminated', 'expired'))        as expired_leases,
      count(*) filter (where end_date <= v_today + interval '30 days')::int as expiring_soon,
      coalesce(sum(rent_amount), 0)                                     as monthly_revenue
    from active_leases
  ),

  tenant_active_ids as (
    select distinct primary_tenant_id as tenant_id from active_leases
  ),

  tenant_agg as (
    select
      count(t.id)::int                                                      as total_tenants,
      count(tai.tenant_id)::int                                             as active_tenants,
      count(t.id)::int - count(tai.tenant_id)::int                         as inactive_tenants,
      count(*) filter (where t.created_at >= date_trunc('month', v_today))::int as new_this_month
    from tenants t
    left join tenant_active_ids tai on tai.tenant_id = t.id
    where exists (
      select 1 from all_leases l2
      where l2.primary_tenant_id = t.id
    )
  ),

  maintenance_agg as (
    select
      count(*)::int                                                                as total,
      -- Open: not completed or cancelled, the trend's set (see the header).
      count(*) filter (where status not in ('completed', 'cancelled'))::int       as open_count,
      count(*) filter (where status = 'in_progress')::int                         as in_progress,
      count(*) filter (where status = 'completed')::int                           as completed,
      count(*) filter (where status = 'completed' and date(completed_at) = v_today)::int as completed_today,
      coalesce(
        avg(extract(epoch from (completed_at - created_at)) / 86400)
        filter (where completed_at is not null), 0
      )                                                                            as avg_resolution_days,
      count(*) filter (where priority = 'low')::int                               as priority_low,
      count(*) filter (where priority = 'normal')::int                            as priority_normal,
      count(*) filter (where priority = 'high')::int                              as priority_high,
      count(*) filter (where priority = 'urgent')::int                            as priority_urgent
    from all_maintenance
  ),

  -- Occupancy today and 30 days ago, both from dashboard_lease_position (see
  -- the migration header): one rule on both dates, so a lease that has
  -- since ended still counts on the day it was running.
  trend_occupancy as (
    select
      (select occupancy_rate from public.dashboard_lease_position(p_user_id, v_today)) as current_val,
      (select occupancy_rate from public.dashboard_lease_position(p_user_id, v_today - 30)) as previous_val
  ),

  -- Scheduled rent today and 30 days ago, from the same leases.
  trend_revenue as (
    select
      (select scheduled_rent from public.dashboard_lease_position(p_user_id, v_today)) as current_val,
      (select scheduled_rent from public.dashboard_lease_position(p_user_id, v_today - 30)) as previous_val
  ),

  -- Tenants with a running lease today and 30 days ago, from the same rule.
  trend_tenants as (
    select
      (select tenant_count from public.dashboard_lease_position(p_user_id, v_today))::numeric as current_val,
      (select tenant_count from public.dashboard_lease_position(p_user_id, v_today - 30))::numeric as previous_val
  ),

  trend_maintenance as (
    select
      count(*) filter (where status not in ('completed', 'cancelled'))::numeric as current_val,
      coalesce((
        select count(*)::numeric
        from all_maintenance
        where created_at <= v_today - interval '30 days'
          and status != 'cancelled'
          and (status != 'completed' or completed_at > v_today - interval '30 days')
      ), 0) as previous_val
    from all_maintenance
  ),

  date_series as (
    select d::date as series_date
    from generate_series(v_today - 29, v_today, '1 day'::interval) d
  ),

  month_series as (
    select date_trunc('month', d)::date as month_start
    from generate_series(
      date_trunc('month', v_today) - interval '5 months',
      date_trunc('month', v_today),
      '1 month'::interval
    ) d
  ),

  -- Each day's occupancy and scheduled rent, from dashboard_lease_position
  -- (see the header): the rule the trends compare, on every day of the series.
  daily_position as (
    select ds.series_date, pos.occupancy_rate, pos.scheduled_rent
    from date_series ds
    cross join lateral public.dashboard_lease_position(p_user_id, ds.series_date) pos
  ),

  ts_occupancy as (
    select jsonb_agg(
      jsonb_build_object('date', to_char(dp.series_date, 'YYYY-MM-DD'), 'value', dp.occupancy_rate)
      order by dp.series_date
    ) as data
    from daily_position dp
  ),

  ts_revenue as (
    select jsonb_agg(
      jsonb_build_object('date', to_char(dp.series_date, 'YYYY-MM-DD'), 'value', dp.scheduled_rent)
      order by dp.series_date
    ) as data
    from daily_position dp
  ),

  -- Each month's scheduled rent on its last day (today, for this month), by
  -- the same rule (see the header).
  ts_revenue_6mo as (
    select jsonb_agg(
      jsonb_build_object('month', to_char(ms.month_start, 'YYYY-MM'),
                         'value', pos.scheduled_rent)
      order by ms.month_start
    ) as data
    from month_series ms
    cross join lateral public.dashboard_lease_position(
      p_user_id,
      least((ms.month_start + interval '1 month' - interval '1 day')::date, v_today)
    ) pos
  ),

  perf_unit_counts as (
    select
      property_id,
      count(*) as total_units,
      count(*) filter (where status = 'occupied') as occupied_units,
      count(*) filter (where status = 'available') as vacant_units
    from all_units
    group by property_id
  ),

  perf_lease_revenues as (
    select
      u.property_id,
      coalesce(sum(l.rent_amount), 0) as monthly_revenue
    from all_units u
    left join active_leases l on l.unit_id = u.id
    group by u.property_id
  ),

  perf_potential_revenues as (
    select
      property_id,
      coalesce(sum(rent_amount), 0) as potential_revenue
    from all_units
    group by property_id
  ),

  perf_open_maintenance as (
    select
      u.property_id,
      count(*) filter (where am.status not in ('completed', 'cancelled'))::int as open_maintenance
    from all_maintenance am
    join maintenance_requests mr on mr.id = am.id
    join all_units u on u.id = mr.unit_id
    group by u.property_id
  ),

  property_perf as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'property_name', op.name,
          'property_id', op.id,
          'total_units', coalesce(puc.total_units, 0),
          'occupied_units', coalesce(puc.occupied_units, 0),
          'vacant_units', coalesce(puc.vacant_units, 0),
          'occupancy_rate', case
            when coalesce(puc.total_units, 0) > 0
            then round((puc.occupied_units::numeric / puc.total_units::numeric) * 100, 2)
            else 0
          end,
          'annual_revenue', coalesce(plr.monthly_revenue, 0) * 12,
          'monthly_revenue', coalesce(plr.monthly_revenue, 0),
          'potential_revenue', coalesce(ppr.potential_revenue, 0),
          'open_maintenance', coalesce(pom.open_maintenance, 0),
          'address', op.address_line1,
          'property_type', op.property_type,
          'status', case
            when coalesce(puc.total_units, 0) = 0 then 'NO_UNITS'
            when coalesce(puc.occupied_units, 0) = 0 then 'vacant'
            when puc.occupied_units = puc.total_units then 'FULL'
            else 'PARTIAL'
          end
        ) order by op.name
      ),
      '[]'::jsonb
    ) as data
    from owner_properties op
    left join perf_unit_counts puc on puc.property_id = op.id
    left join perf_lease_revenues plr on plr.property_id = op.id
    left join perf_potential_revenues ppr on ppr.property_id = op.id
    left join perf_open_maintenance pom on pom.property_id = op.id
  ),

  recent_activities as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id::text,
          'title', a.title,
          'description', a.description,
          'activity_type', a.activity_type,
          'entity_type', a.entity_type,
          'entity_id', a.entity_id::text,
          'user_id', a.user_id::text,
          'created_at', a.created_at
        ) order by a.created_at desc
      ),
      '[]'::jsonb
    ) as data
    from (
      select id, title, description, activity_type, entity_type, entity_id, user_id, created_at
      from activity
      where user_id = p_user_id
      order by created_at desc
      limit 10
    ) a
  )

  select jsonb_build_object(
    'stats', jsonb_build_object(
      'properties', jsonb_build_object(
        'total',           pa.total_props,
        'occupied',        pa.occupied_props,
        'vacant',          pa.vacant_props,
        'occupancyRate',   pa.occupancy_rate,
        'totalMonthlyRent', ua.total_actual_rent,
        'averageRent',     ua.avg_rent
      ),
      'tenants', jsonb_build_object(
        'total',         ta.total_tenants,
        'active',        ta.active_tenants,
        'inactive',      ta.inactive_tenants,
        'newThisMonth',  ta.new_this_month
      ),
      'units', jsonb_build_object(
        'total',              ua.total_units,
        'occupied',           ua.occupied_units,
        'vacant',             ua.total_units - ua.occupied_units,
        'maintenance',        ua.maintenance_units,
        'available',          ua.vacant_units,
        'averageRent',        ua.avg_rent,
        'occupancyRate',      case when ua.total_units > 0
                                then round((ua.occupied_units::decimal / ua.total_units::decimal) * 100, 2)
                                else 0 end,
        'occupancyChange',    tocc.current_val - tocc.previous_val,
        'occupancyChangeWindow', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
        'totalPotentialRent', ua.total_potential_rent,
        'totalActualRent',    ua.total_actual_rent
      ),
      'leases', jsonb_build_object(
        'total',        la.total_leases,
        'active',       la.active_leases_count,
        'expired',      la.expired_leases,
        'expiringSoon', la.expiring_soon
      ),
      'maintenance', jsonb_build_object(
        'total',           ma.total,
        'open',            ma.open_count,
        'inProgress',      ma.in_progress,
        'completed',       ma.completed,
        'completedToday',  ma.completed_today,
        'avgResolutionTime', ma.avg_resolution_days,
        'byPriority', jsonb_build_object(
          'low',    ma.priority_low,
          'normal', ma.priority_normal,
          'high',   ma.priority_high,
          'urgent', ma.priority_urgent
        )
      ),
      'revenue', jsonb_build_object(
        'monthly', la.monthly_revenue,
        'yearly',  la.monthly_revenue * 12,
        'growth',  case
          when trev.previous_val > 0
          then round(((trev.current_val - trev.previous_val) / trev.previous_val) * 100, 2)
          else null
        end,
        'growthWindow', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD')
      )
    ),
    'trends', jsonb_build_object(
      'occupancy_rate', jsonb_build_object(
        'current', tocc.current_val,
        'previous', tocc.previous_val,
        'change', tocc.current_val - tocc.previous_val,
        'percentChange', case
          when tocc.previous_val > 0
          then round(((tocc.current_val - tocc.previous_val) / tocc.previous_val) * 100, 2)
          else null
        end,
        'window', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
        'trend', case
          when tocc.current_val > tocc.previous_val then 'up'
          when tocc.current_val < tocc.previous_val then 'down'
          else 'stable'
        end
      ),
      'monthly_revenue', jsonb_build_object(
        'current', trev.current_val,
        'previous', trev.previous_val,
        'change', trev.current_val - trev.previous_val,
        'percentChange', case
          when trev.previous_val > 0
          then round(((trev.current_val - trev.previous_val) / trev.previous_val) * 100, 2)
          else null
        end,
        'window', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
        'trend', case
          when trev.current_val > trev.previous_val then 'up'
          when trev.current_val < trev.previous_val then 'down'
          else 'stable'
        end
      ),
      'active_tenants', jsonb_build_object(
        'current', tten.current_val,
        'previous', tten.previous_val,
        'change', tten.current_val - tten.previous_val,
        'percentChange', case
          when tten.previous_val > 0
          then round(((tten.current_val - tten.previous_val) / tten.previous_val) * 100, 2)
          else null
        end,
        'window', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
        'trend', case
          when tten.current_val > tten.previous_val then 'up'
          when tten.current_val < tten.previous_val then 'down'
          else 'stable'
        end
      ),
      'open_maintenance', jsonb_build_object(
        'current', tmnt.current_val,
        'previous', tmnt.previous_val,
        'change', tmnt.current_val - tmnt.previous_val,
        'percentChange', case
          when tmnt.previous_val > 0
          then round(((tmnt.current_val - tmnt.previous_val) / tmnt.previous_val) * 100, 2)
          else null
        end,
        'window', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
        'trend', case
          when tmnt.current_val > tmnt.previous_val then 'up'
          when tmnt.current_val < tmnt.previous_val then 'down'
          else 'stable'
        end
      )
    ),
    'time_series', jsonb_build_object(
      'occupancy_rate', coalesce(tso.data, '[]'::jsonb),
      'monthly_revenue', coalesce(tsr.data, '[]'::jsonb),
      'monthly_revenue_6mo', coalesce(ts6.data, '[]'::jsonb)
    ),
    'property_performance', pp.data,
    'activities', ra.data
  ) into v_result
  from property_agg pa
  cross join unit_agg ua
  cross join tenant_agg ta
  cross join lease_agg la
  cross join maintenance_agg ma
  cross join trend_occupancy tocc
  cross join trend_revenue trev
  cross join trend_tenants tten
  cross join trend_maintenance tmnt
  cross join ts_occupancy tso
  cross join ts_revenue tsr
  cross join ts_revenue_6mo ts6
  cross join property_perf pp
  cross join recent_activities ra;

  return v_result;
end;
$function$;

revoke all on function public.get_dashboard_data_v2(uuid, date) from public, anon, authenticated;
grant execute on function public.get_dashboard_data_v2(uuid, date) to authenticated, service_role;

comment on function public.get_dashboard_data_v2(uuid, date) is
  'Unified dashboard data fetch. Phase 4 (CHART-01) adds time_series.monthly_revenue_6mo for the RevenueAreaChart 6mo toggle.';

drop function if exists public.get_dashboard_stats(uuid);

create function public.get_dashboard_stats(p_user_id uuid, p_today date default current_date)
returns json
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_result json;
BEGIN
  -- SECURITY: Verify caller owns the requested data
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  WITH
  owner_properties AS (
    SELECT id
    FROM properties
    WHERE owner_user_id = p_user_id
      AND status != 'inactive'
  ),

  unit_agg AS (
    SELECT
      COUNT(*) FILTER (WHERE u.status <> 'inactive')::int AS total_units,
      COUNT(*) FILTER (WHERE u.status = 'occupied')::int   AS occupied_units,
      COUNT(*) FILTER (WHERE u.status = 'available')::int  AS vacant_units,
      COUNT(*) FILTER (WHERE u.status = 'maintenance')::int AS maintenance_units,
      COALESCE(AVG(u.rent_amount) FILTER (WHERE u.status <> 'inactive'), 0) AS avg_rent,
      COALESCE(SUM(u.rent_amount) FILTER (WHERE u.status <> 'inactive'), 0) AS total_potential_rent,
      COALESCE(SUM(u.rent_amount) FILTER (WHERE u.status = 'occupied'), 0) AS total_actual_rent
    FROM units u
    WHERE u.property_id IN (SELECT id FROM owner_properties)
  ),

  property_unit_counts AS (
    SELECT
      u.property_id,
      COUNT(*) FILTER (WHERE u.status = 'occupied')::int AS occ,
      COUNT(*) FILTER (WHERE u.status <> 'inactive')::int AS tot
    FROM units u
    WHERE u.property_id IN (SELECT id FROM owner_properties)
    GROUP BY u.property_id
  ),
  property_agg AS (
    SELECT
      COUNT(op.id)::int                                                   AS total_props,
      COUNT(*) FILTER (WHERE COALESCE(puc.occ, 0) > 0)::int              AS occupied_props,
      COUNT(*) FILTER (WHERE COALESCE(puc.occ, 0) = 0)::int              AS vacant_props,
      COALESCE(
        ROUND(
          (SUM(COALESCE(puc.occ, 0))::decimal /
           NULLIF(SUM(COALESCE(puc.tot, 0))::decimal, 0)) * 100, 2),
        0
      )                                                                   AS occupancy_rate,
      COALESCE(SUM(ua.total_actual_rent), 0)                             AS monthly_rent,
      COALESCE(SUM(ua.avg_rent), 0)                                      AS avg_rent
    FROM owner_properties op
    LEFT JOIN property_unit_counts puc ON puc.property_id = op.id
    CROSS JOIN unit_agg ua
  ),

  active_leases AS (
    SELECT
      l.id,
      l.primary_tenant_id,
      l.rent_amount,
      l.end_date
    FROM leases l
    WHERE l.owner_user_id = p_user_id
      AND l.lease_status = 'active'
  ),
  lease_agg AS (
    SELECT
      (SELECT COUNT(*)::int FROM leases WHERE owner_user_id = p_user_id AND lease_status <> 'inactive') AS total_leases,
      COUNT(*)::int                                                                      AS active_leases,
      (SELECT COUNT(*)::int FROM leases
       WHERE owner_user_id = p_user_id
         AND lease_status IN ('ended', 'terminated', 'expired'))                         AS expired_leases,
      COUNT(*) FILTER (WHERE end_date <= v_today + INTERVAL '30 days')::int         AS expiring_soon,
      COALESCE(SUM(rent_amount), 0)                                                      AS monthly_revenue
    FROM active_leases
  ),

  tenant_active_ids AS (
    SELECT DISTINCT primary_tenant_id AS tenant_id
    FROM active_leases
  ),
  tenant_agg AS (
    SELECT
      COUNT(t.id)::int                                                     AS total_tenants,
      COUNT(tai.tenant_id)::int                                            AS active_tenants,
      COUNT(t.id)::int - COUNT(tai.tenant_id)::int                        AS inactive_tenants,
      COUNT(*) FILTER (WHERE t.created_at >= DATE_TRUNC('month', v_today))::int AS new_this_month
    FROM tenants t
    LEFT JOIN tenant_active_ids tai ON tai.tenant_id = t.id
    WHERE EXISTS (
      SELECT 1 FROM leases l2
      JOIN units u2 ON u2.id = l2.unit_id
      WHERE u2.property_id IN (SELECT id FROM owner_properties)
        AND l2.primary_tenant_id = t.id
        AND l2.lease_status <> 'inactive'
    )
  ),

  maintenance_agg AS (
    SELECT
      COUNT(*)::int                                                               AS total,
      COUNT(*) FILTER (WHERE status NOT IN ('completed', 'cancelled'))::int      AS open_count,
      COUNT(*) FILTER (WHERE status = 'in_progress')::int                        AS in_progress,
      COUNT(*) FILTER (WHERE status = 'completed')::int                          AS completed,
      COUNT(*) FILTER (WHERE status = 'completed' AND DATE(completed_at) = v_today)::int AS completed_today,
      COALESCE(
        AVG(EXTRACT(EPOCH FROM (completed_at - created_at)) / 86400)
        FILTER (WHERE completed_at IS NOT NULL), 0
      )                                                                           AS avg_resolution_days,
      COUNT(*) FILTER (WHERE priority = 'low')::int                              AS priority_low,
      COUNT(*) FILTER (WHERE priority = 'normal')::int                           AS priority_normal,
      COUNT(*) FILTER (WHERE priority = 'high')::int                             AS priority_high,
      COUNT(*) FILTER (WHERE priority = 'urgent')::int                           AS priority_urgent
    FROM maintenance_requests
    WHERE owner_user_id = p_user_id
  ),

  -- The occupancy and scheduled rent the trends compare, today and 30 days
  -- ago, both from dashboard_lease_position (see the migration header).
  trend_now AS (
    SELECT * FROM public.dashboard_lease_position(p_user_id, v_today)
  ),
  trend_then AS (
    SELECT * FROM public.dashboard_lease_position(p_user_id, v_today - 30)
  )

  SELECT json_build_object(
    'properties', json_build_object(
      'total',           pa.total_props,
      'occupied',        pa.occupied_props,
      'vacant',          pa.vacant_props,
      'occupancyRate',   pa.occupancy_rate,
      'totalMonthlyRent', (SELECT total_actual_rent FROM unit_agg),
      'averageRent',     (SELECT avg_rent FROM unit_agg)
    ),
    'tenants', json_build_object(
      'total',         ta.total_tenants,
      'active',        ta.active_tenants,
      'inactive',      ta.inactive_tenants,
      'newThisMonth',  ta.new_this_month
    ),
    'units', json_build_object(
      'total',              ua.total_units,
      'occupied',           ua.occupied_units,
      'vacant',             ua.vacant_units,
      'maintenance',        ua.maintenance_units,
      'available',          ua.vacant_units,
      'averageRent',        ua.avg_rent,
      'occupancyRate',      CASE WHEN ua.total_units > 0
                              THEN ROUND((ua.occupied_units::decimal / ua.total_units::decimal) * 100, 2)
                              ELSE 0 END,
      'occupancyChange',    tn.occupancy_rate - tt.occupancy_rate,
      'occupancyChangeWindow', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD'),
      'totalPotentialRent', ua.total_potential_rent,
      'totalActualRent',    ua.total_actual_rent
    ),
    'leases', json_build_object(
      'total',        la.total_leases,
      'active',       la.active_leases,
      'expired',      la.expired_leases,
      'expiringSoon', la.expiring_soon
    ),
    'maintenance', json_build_object(
      'total',           ma.total,
      'open',            ma.open_count,
      'inProgress',      ma.in_progress,
      'completed',       ma.completed,
      'completedToday',  ma.completed_today,
      'avgResolutionTime', ma.avg_resolution_days,
      'byPriority', json_build_object(
        'low',    ma.priority_low,
        'normal', ma.priority_normal,
        'high',   ma.priority_high,
        'urgent', ma.priority_urgent
      )
    ),
    'revenue', json_build_object(
      'monthly', la.monthly_revenue,
      'yearly',  la.monthly_revenue * 12,
      'growth',  CASE WHEN tt.scheduled_rent > 0
                   THEN ROUND(((tn.scheduled_rent - tt.scheduled_rent) / tt.scheduled_rent) * 100, 2)
                   ELSE NULL END,
      'growthWindow', to_char(v_today - 30, 'YYYY-MM-DD') || '/' || to_char(v_today, 'YYYY-MM-DD')
    )
  ) INTO v_result
  FROM property_agg pa
  CROSS JOIN unit_agg ua
  CROSS JOIN tenant_agg ta
  CROSS JOIN lease_agg la
  CROSS JOIN maintenance_agg ma
  CROSS JOIN trend_now tn
  CROSS JOIN trend_then tt;

  RETURN v_result;
END;
$function$;

revoke all on function public.get_dashboard_stats(uuid, date) from public, anon, authenticated;
grant execute on function public.get_dashboard_stats(uuid, date) to authenticated, service_role;

comment on function public.get_dashboard_stats(uuid, date) is
  'Dashboard statistics. OPTIMIZED: single CTE pass. SEC-01: auth.uid() guard.';

drop function if exists public.get_dashboard_time_series(uuid, text, integer);

create function public.get_dashboard_time_series(p_user_id uuid, p_metric_name text, p_days integer default 30, p_today date default current_date)
returns table(date text, value numeric)
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_date date;
BEGIN
  -- SECURITY: Verify caller owns the requested data
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  FOR v_date IN
    SELECT generate_series(v_today - (p_days - 1), v_today, '1 day'::interval)::date
  LOOP
    date := to_char(v_date, 'YYYY-MM-DD');

    CASE p_metric_name
      WHEN 'occupancy_rate' THEN
        SELECT coalesce(
          round(
            count(*) FILTER (WHERE u.status = 'occupied')::numeric /
            nullif(count(*) FILTER (WHERE u.status <> 'inactive')::numeric, 0) * 100, 2
          ), 0
        ) INTO value
        FROM units u
        WHERE u.property_id IN (SELECT id FROM properties WHERE owner_user_id = p_user_id);

      WHEN 'monthly_revenue' THEN
        SELECT coalesce(sum(rent_amount), 0) INTO value
        FROM leases
        WHERE owner_user_id = p_user_id
          AND lease_status = 'active'
          AND start_date <= v_date
          AND (end_date IS NULL OR end_date >= v_date);

      WHEN 'open_maintenance' THEN
        SELECT count(*)::numeric INTO value
        FROM maintenance_requests
        WHERE owner_user_id = p_user_id
          AND date(created_at) <= v_date
          AND (status != 'completed' OR date(completed_at) > v_date);

      ELSE
        value := 0;
    END CASE;

    RETURN NEXT;
  END LOOP;
END;
$function$;

revoke all on function public.get_dashboard_time_series(uuid, text, integer, date) from public, anon, authenticated;
grant execute on function public.get_dashboard_time_series(uuid, text, integer, date) to authenticated, service_role;

comment on function public.get_dashboard_time_series(uuid, text, integer, date) is
  'Returns time-series data for dashboard metrics over specified days';

drop function if exists public.get_lease_stats(uuid);

create function public.get_lease_stats(p_user_id uuid, p_today date default current_date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_result jsonb;
  v_active_count integer;
  v_total_rent numeric;
  v_total_deposits numeric;
  v_avg_rent numeric;
begin
  -- SEC-01: Validate caller identity
  if p_user_id != (select auth.uid()) then
    raise exception 'Unauthorized';
  end if;

  -- Counts (single table scan with FILTER)
  select
    jsonb_build_object(
      'totalLeases', count(*) filter (where lease_status != 'inactive'),
      'activeLeases', count(*) filter (where lease_status = 'active'),
      'expiredLeases', count(*) filter (where lease_status = 'expired'),
      'terminatedLeases', count(*) filter (where lease_status = 'terminated'),
      'expiringLeases', count(*) filter (
        where lease_status = 'active'
        and end_date between v_today and v_today + 30
      )
    )
  into v_result
  from leases
  where owner_user_id = p_user_id;

  -- Rent aggregates (only active leases)
  select
    count(*),
    coalesce(sum(rent_amount), 0),
    coalesce(sum(security_deposit), 0)
  into v_active_count, v_total_rent, v_total_deposits
  from leases
  where owner_user_id = p_user_id
    and lease_status = 'active';

  v_avg_rent := case when v_active_count > 0
    then v_total_rent / v_active_count
    else 0
  end;

  -- Merge aggregates into result
  v_result := v_result || jsonb_build_object(
    'totalMonthlyRent', v_total_rent,
    'averageRent', v_avg_rent,
    'total_security_deposits', v_total_deposits
  );

  return v_result;
end;
$function$;

revoke all on function public.get_lease_stats(uuid, date) from public, anon, authenticated;
grant execute on function public.get_lease_stats(uuid, date) to authenticated, service_role;

drop function if exists public.calculate_monthly_metrics(uuid);

create function public.calculate_monthly_metrics(p_user_id uuid, p_today date default current_date)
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
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;
  SELECT coalesce(jsonb_agg(
    jsonb_build_object('month', to_char(month_date, 'YYYY-MM'),
      'revenue', 0, 'expenses', coalesce(expenses, 0),
      'net_income', -coalesce(expenses, 0), 'cash_flow', -coalesce(expenses, 0))
    ORDER BY month_date), '[]'::jsonb) INTO v_result
  FROM (SELECT generate_series(date_trunc('month', v_today) - interval '11 months',
      date_trunc('month', v_today), interval '1 month')::date AS month_date) months
  LEFT JOIN LATERAL (
    SELECT sum(e.amount) AS expenses FROM expenses e
    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
    WHERE mr.owner_user_id = p_user_id AND e.status <> 'inactive'
      AND date_trunc('month', e.expense_date) = months.month_date
  ) exp ON true;
  RETURN v_result;
END;
$function$;

revoke all on function public.calculate_monthly_metrics(uuid, date) from public, anon, authenticated;
grant execute on function public.calculate_monthly_metrics(uuid, date) to authenticated, service_role;

comment on function public.calculate_monthly_metrics(uuid, date) is
  'Returns monthly financial metrics for the last 12 months. FIXED: Uses owner_user_id directly.';
