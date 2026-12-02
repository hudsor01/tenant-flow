-- Owner-local dates, analytics family (phase 66.3.1, DATE-01 / DATE-03).
-- Part 2 of 3 of the owner-local dates change.
--
-- The report and analytics RPCs set every window from "today": the
-- year-to-date start and the period end of Reports -> Expenses and the
-- financial overview, the trailing 12 months of the expense, revenue,
-- occupancy and maintenance series, and the trailing 7d to 365d property
-- performance window. They read current_date, the UTC day, so from 18:00 CST
-- (19:00 CDT) until midnight a Central owner's windows ended a day ahead, and
-- on the last evening of a month the 12-month series had already moved on.
--
-- Each function here takes the same p_today date default current_date LAST
-- parameter as migration A1 (owner_local_dates_dashboard) and reads the
-- owner's day only through public.owner_local_day(p_today), which A1
-- created. A1's header applies unchanged: the deployed client omits p_today
-- and keeps today's UTC behaviour; the old identity is dropped in this file
-- so that a named call is not ambiguous (42725); DROP + CREATE grants EXECUTE
-- to PUBLIC, and for anon the identity guard passes, so every function is
-- revoked from public, anon and authenticated and granted exactly its
-- production set (authenticated, service_role for all six); and comparisons
-- between a timestamptz column and the day still cut at UTC midnight of that
-- day (here, the completed_at and created_at bounds of the maintenance trend
-- months).
--
-- get_expense_summary and get_financial_overview: p_start_date defaulted to
-- date_trunc('year', CURRENT_DATE), January 1 of the UTC year. A parameter
-- default cannot read another parameter, so it is now default null and the
-- body resolves it right after the identity guard, to January 1 of the
-- owner's year:
--   p_start_date := coalesce(p_start_date, date_trunc('year', v_today)::date)
-- Omitting both p_start_date and p_today gives exactly the old behaviour. An
-- explicit p_start_date null now means January 1 of the owner's year instead
-- of an empty period; no caller sends one.
--
-- get_property_performance_analytics: only the trailing window
-- (v_today - v_days .. v_today) reads the day. An explicit
-- 'YYYY-MM-DD..YYYY-MM-DD' range is unchanged.
--
-- Bodies are production's pg_get_functiondef of 2026-12-02 (md5-checked
-- baselines) with only these edits: one declared v_today, read through
-- public.owner_local_day(p_today), replaces every owner-day current_date and
-- CURRENT_DATE, plus the p_start_date resolution above. The em dash in two
-- body comments (get_expense_summary, get_financial_overview) is written as
-- a hyphen, so the file stays ASCII. Everything else, the identity guards
-- included, is verbatim.

drop function if exists public.get_expense_summary(uuid, date, date);

create function public.get_expense_summary(p_user_id uuid, p_start_date date default null, p_end_date date default null, p_today date default current_date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_result jsonb;
  v_categories jsonb;
  v_monthly jsonb;
  v_total_amount numeric;
  v_monthly_avg numeric;
  -- The period ends today when no end is given (see the migration header).
  v_end date := coalesce(p_end_date, v_today);
  v_prior_start date;
  v_prior_end date;
  v_prior_total numeric;
  v_yoy_change numeric;
  v_prior_period text;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied: cannot request data for another user';
  end if;
  p_start_date := coalesce(p_start_date, date_trunc('year', v_today)::date);

  -- Spend breakdown for the selected period, grouped by vendor; NULL for no
  -- vendor (see the migration header).
  with cat as (
    select
      case when nullif(btrim(e.vendor_name), '') is null then null else e.vendor_name end as category,
      sum(e.amount) as total
    from expenses e
    join maintenance_requests mr on mr.id = e.maintenance_request_id
    where mr.owner_user_id = p_user_id
      and e.status <> 'inactive'
      and e.expense_date >= p_start_date
      and e.expense_date <= v_end
    group by 1
  ),
  totals as (select coalesce(sum(total), 0) as grand from cat)
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'category', c.category,
      'amount', c.total,
      'percentage', round((c.total / nullif(t.grand, 0) * 100)::numeric, 2)
    )
  ), '[]'::jsonb) into v_categories
  from cat c cross join totals t;

  -- Monthly totals for the trailing 12 months (zero-filled) - a fixed rolling
  -- series, NOT the selected period.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'month', to_char(month_date, 'YYYY-MM'),
      'amount', coalesce(monthly_total, 0)
    )
    order by month_date
  ), '[]'::jsonb) into v_monthly
  from (
    select
      generate_series(
        date_trunc('month', v_today) - interval '11 months',
        date_trunc('month', v_today),
        interval '1 month'
      )::date as month_date
  ) months
  left join (
    select
      date_trunc('month', e.expense_date)::date as expense_month,
      sum(e.amount) as monthly_total
    from expenses e
    join maintenance_requests mr on mr.id = e.maintenance_request_id
    where mr.owner_user_id = p_user_id
      and e.status <> 'inactive'
      and e.expense_date >= date_trunc('month', v_today) - interval '11 months'
    group by date_trunc('month', e.expense_date)
  ) exp on months.month_date = exp.expense_month;

  -- Period total.
  select coalesce(sum(e.amount), 0) into v_total_amount
  from expenses e
  join maintenance_requests mr on mr.id = e.maintenance_request_id
  where mr.owner_user_id = p_user_id
    and e.status <> 'inactive'
    and e.expense_date >= p_start_date
    and e.expense_date <= v_end;

  -- Year over year: the same dates one year earlier. Only for a period with a
  -- calendar day at each end ('-infinity' has no year before it).
  if isfinite(p_start_date) and isfinite(v_end) then
    v_prior_start := (p_start_date - interval '1 year')::date;
    v_prior_end := (v_end - interval '1 year')::date;
    select coalesce(sum(e.amount), 0) into v_prior_total
    from expenses e
    join maintenance_requests mr on mr.id = e.maintenance_request_id
    where mr.owner_user_id = p_user_id
      and e.status <> 'inactive'
      and e.expense_date >= v_prior_start
      and e.expense_date <= v_prior_end;
    v_prior_period := to_char(v_prior_start, 'YYYY-MM-DD') || '/' || to_char(v_prior_end, 'YYYY-MM-DD');
    v_yoy_change := case when v_prior_total > 0
      then round(((v_total_amount - v_prior_total) / v_prior_total * 100)::numeric, 2)
      else null end;
  end if;

  -- Month-weighted average over the trailing-12-month series.
  select coalesce(avg((m->>'amount')::numeric), 0) into v_monthly_avg
  from jsonb_array_elements(v_monthly) m;

  v_result := jsonb_build_object(
    'categories', v_categories,
    'monthly_totals', v_monthly,
    'total_amount', v_total_amount,
    'monthly_average', round(v_monthly_avg::numeric, 2),
    'year_over_year_change', v_yoy_change,
    'year_over_year_prior_period', v_prior_period
  );

  return v_result;
end;
$function$;

revoke all on function public.get_expense_summary(uuid, date, date, date) from public, anon, authenticated;
grant execute on function public.get_expense_summary(uuid, date, date, date) to authenticated, service_role;

drop function if exists public.get_financial_overview(uuid, date, date);

create function public.get_financial_overview(p_user_id uuid, p_start_date date default null, p_end_date date default null, p_today date default current_date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_total_revenue numeric; v_total_expenses numeric; v_net_income numeric;
  -- The period's last day (see THE PERIOD).
  v_end date := coalesce(p_end_date, v_today);
  v_leases jsonb;
BEGIN
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;
  p_start_date := coalesce(p_start_date, date_trunc('year', v_today)::date);
  -- Revenue stays active-lease MRR (point-in-time; period-historical revenue is
  -- not in the data model - documented BILL-02 limitation).
  SELECT coalesce(sum(rent_amount) * 12, 0) INTO v_total_revenue FROM leases
  WHERE owner_user_id = p_user_id AND lease_status = 'active';
  SELECT coalesce(sum(e.amount), 0) INTO v_total_expenses FROM expenses e
  JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
  JOIN units u ON u.id = mr.unit_id JOIN properties p ON p.id = u.property_id
  WHERE p.owner_user_id = p_user_id AND e.status <> 'inactive'
    AND e.expense_date >= p_start_date
    AND e.expense_date <= v_end;
  v_net_income := v_total_revenue - v_total_expenses;
  -- LEASE PROFITABILITY (see the header).
  WITH lease_receipts AS (
    SELECT lr.lease_id, SUM(lr.amount)::numeric AS received
    FROM public.rent_ledger_receipts(p_user_id) lr
    WHERE lr.received_date >= p_start_date AND lr.received_date <= v_end
    GROUP BY lr.lease_id
  ),
  attributed_expenses AS (
    SELECT DISTINCT ON (e.id) e.id, e.amount, l.id AS lease_id
    FROM expenses e
    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id AND mr.owner_user_id = p_user_id
    JOIN public.rent_ledger_leases(p_user_id) ll ON true
    JOIN leases l ON l.id = ll.lease_id AND l.unit_id = mr.unit_id
    WHERE e.status <> 'inactive'
      AND e.expense_date >= p_start_date AND e.expense_date <= v_end
      AND l.lease_status IN ('active', 'ended', 'expired', 'terminated')
      AND l.start_date <= e.expense_date
      AND (l.end_date IS NULL OR l.end_date >= e.expense_date)
    ORDER BY e.id, l.start_date DESC, l.id
  ),
  lease_expenses AS (
    SELECT ae.lease_id, SUM(ae.amount)::numeric AS spent
    FROM attributed_expenses ae
    GROUP BY ae.lease_id
  ),
  -- The leases with a receipt or an expense in the period: both sides read
  -- the helpers' leases, so a soft-deleted lease is in neither.
  listed_leases AS (
    SELECT lease_id FROM lease_receipts
    UNION
    SELECT lease_id FROM lease_expenses
  ),
  lease_rows AS (
    SELECT l.id AS lease_id, p.name AS property_name,
      coalesce(p.status = 'inactive', false) AS property_deleted, u.unit_number,
      coalesce(nullif(trim(concat_ws(' ', t.first_name, t.last_name)), ''), nullif(trim(t.name), '')) AS tenant_name,
      coalesce(r.received, 0)::numeric AS rent_received,
      coalesce(x.spent, 0)::numeric AS expenses
    FROM listed_leases ls
    JOIN leases l ON l.id = ls.lease_id
    LEFT JOIN units u ON u.id = l.unit_id
    LEFT JOIN properties p ON p.id = u.property_id
    LEFT JOIN tenants t ON t.id = l.primary_tenant_id
    LEFT JOIN lease_receipts r ON r.lease_id = l.id
    LEFT JOIN lease_expenses x ON x.lease_id = l.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'lease_id', lr.lease_id, 'property_name', lr.property_name,
      'property_deleted', lr.property_deleted, 'unit_number', lr.unit_number,
      'tenant_name', lr.tenant_name, 'rent_received', lr.rent_received,
      'expenses', lr.expenses, 'net', lr.rent_received - lr.expenses)
    ORDER BY lr.rent_received - lr.expenses DESC, lr.property_name, lr.unit_number, lr.lease_id), '[]'::jsonb)
  INTO v_leases
  FROM lease_rows lr;
  RETURN jsonb_build_object(
    'overview', jsonb_build_object('total_revenue', v_total_revenue,
      'total_expenses', v_total_expenses, 'net_income', v_net_income),
    'lease_profitability', jsonb_build_object(
      'window', to_char(p_start_date, 'YYYY-MM-DD') || '/' || to_char(v_end, 'YYYY-MM-DD'),
      'leases', v_leases)
  );
END;
$function$;

revoke all on function public.get_financial_overview(uuid, date, date, date) from public, anon, authenticated;
grant execute on function public.get_financial_overview(uuid, date, date, date) to authenticated, service_role;

drop function if exists public.get_revenue_trends_optimized(uuid, integer);

create function public.get_revenue_trends_optimized(p_user_id uuid, p_months integer default 12, p_today date default current_date)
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

revoke all on function public.get_revenue_trends_optimized(uuid, integer, date) from public, anon, authenticated;
grant execute on function public.get_revenue_trends_optimized(uuid, integer, date) to authenticated, service_role;

drop function if exists public.get_occupancy_trends_optimized(uuid, integer);

create function public.get_occupancy_trends_optimized(p_owner_id uuid, p_months integer default 12, p_today date default current_date)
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

revoke all on function public.get_occupancy_trends_optimized(uuid, integer, date) from public, anon, authenticated;
grant execute on function public.get_occupancy_trends_optimized(uuid, integer, date) to authenticated, service_role;
