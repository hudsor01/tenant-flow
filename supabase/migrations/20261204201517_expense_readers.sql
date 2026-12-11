-- Expense readers read expenses directly (phase 66.4, EXP-06; D-24..D-28,
-- C-1). Migration M4 of 4.
--
-- An expense used to exist only as the cost of a maintenance request, so
-- every reader reached expenses through maintenance_requests (and
-- get_financial_overview through the request's unit and property as well).
-- Since 20261204174528_expenses_any_property_cost an expense belongs to an
-- owner and a property directly, with an optional unit and request; an
-- expense with no request is invisible to every join through requests. The
-- five readers below now read expenses by e.owner_user_id (and
-- e.property_id where a reader groups by property), so every expense, with
-- or without a request, is counted exactly once (D-25). The BEFORE trigger
-- of that migration derives owner_user_id, property_id and unit_id from the
-- request on every request-linked row, so a maintenance expense lands in
-- exactly the same rows as before. This file must be applied after it (the
-- bodies read e.owner_user_id, e.property_id, e.unit_id and e.category).
--
-- Each reader keeps production's exclusion of soft-deleted expenses
-- (e.status <> 'inactive'; the status CHECK allows only 'active' and
-- 'inactive', so this is D-25's "status = 'active'").
--
-- calculate_monthly_metrics, get_expense_summary (its four reads),
-- get_financial_overview (the total): the join through requests is replaced
-- by e.owner_user_id = p_user_id.
--
-- get_maintenance_analytics (C-1): it reports MAINTENANCE spend -
-- total_cost, costed_requests (requests with at least one expense),
-- average_cost = total_cost / costed_requests, the monthly cost series and
-- vendor_performance with jobs. Its three reads become e.owner_user_id =
-- v_user_id AND e.maintenance_request_id IS NOT NULL, so a mortgage payment
-- or an insurance premium is never maintenance spend and never dilutes the
-- per-request average. vendor_performance still groups by vendor_name. The
-- comment above it no longer says get_expense_summary names vendors the
-- same way, since it now groups by category.
--
-- get_expense_summary.categories (D-27): grouped by e.category, the slug
-- (NOT NULL, one of the 15 the CHECK allows, so there is no NULL bucket),
-- in a deterministic order (total desc, then slug); production grouped by
-- vendor_name with NULL for no vendor, in no stated order. The key stays
-- 'category'; only its meaning changes, from vendor to slug. The browser and
-- the Edge Functions label a slug through
-- supabase/functions/_shared/expense-categories.ts. The comment above the
-- CTE says so instead of "grouped by vendor".
--
-- get_financial_overview lease profitability (D-24): an expense is
-- attributed to the lease on its OWN unit (l.unit_id = e.unit_id, was the
-- request's unit) whose dates cover expense_date, DISTINCT ON (e.id) kept so
-- overlapping leases never count it twice. A whole-property expense (no
-- unit) is in the overview total and on no lease row.
--
-- get_property_performance_analytics: property_expenses joins expenses on
-- e.property_id = p.id (was property -> units -> requests -> expenses), so
-- an expense with no unit or request counts on its property.
--
-- Inactive properties (D-28): each reader's rule carries over unchanged. No
-- reader excludes a soft-deleted property's expenses from its totals (the
-- financial total used to reach the property only to filter its owner);
-- lease rows still flag property_deleted; the property performance list
-- (listed_properties) is production's text, verbatim.
--
-- D-26: calculate_maintenance_metrics is NOT re-created. It reads only
-- maintenance_requests.actual_cost / estimated_cost, has no caller in the app
-- or the Edge Functions, and feeds no total that also sums expenses, so
-- expenses stay the only cost source.
--
-- Bodies are production's pg_get_functiondef of 2026-12-03 (prod-baseline/
-- in .planning/phases/66.4-record-any-expense/) with only these edits: the
-- expense reads above, the order by on categories, and the two comments
-- named above. Body comments that say "see the migration header" or "see the
-- header" point to the migration that introduced the rule:
-- 20261110123116_property_performance_rent_received (property performance),
-- 20261110123120_expense_summary_year_over_year (expense summary),
-- 20261110123122_maintenance_analytics_costs_and_trends (maintenance) and
-- 20261110123124_financial_overview_drop_dead_keys (financial overview).
-- Everything else, the identity guards and the 66.3.1 p_today signatures
-- included, is verbatim. Signatures do not change, so CREATE OR REPLACE
-- keeps each function's OID, ACL (postgres, authenticated, service_role) and
-- comment; this file therefore drops, revokes and grants nothing.
--
-- Rollout: applied LAST of the four 66.4 migrations (plan 21), on
-- 2026-12-04, ahead of the client merge. From the apply until the new client
-- deploys, main's client reads get_expense_summary's categories (now
-- category slugs) as vendor names: Reports -> Expenses, Tax Documents, the
-- year-end table and the analytics breakdown list slugs such as 'repairs'
-- under "Expenses by Vendor", and the vendor breakdown is gone. The deployed
-- export-report, generate-pdf and export-user-data write the same labels into
-- CSV, XLSX and PDF files until they are redeployed from main (RESEARCH
-- Pitfall 3). The window is the whole time from this apply to the merge and
-- those deploys, not minutes: the PR stayed open in review after the apply
-- (66.4-22 review cycle 7). Never roll this back while the new client is
-- live. After apply: md5(prosrc) against this file and an ACL sweep of the
-- five functions.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

CREATE OR REPLACE FUNCTION public.calculate_monthly_metrics(p_user_id uuid, p_today date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    WHERE e.owner_user_id = p_user_id AND e.status <> 'inactive'
      AND date_trunc('month', e.expense_date) = months.month_date
  ) exp ON true;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_expense_summary(p_user_id uuid, p_start_date date DEFAULT NULL::date, p_end_date date DEFAULT NULL::date, p_today date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Spend breakdown for the selected period, grouped by category slug
  -- (category is NOT NULL, so there is no NULL bucket), largest first, ties
  -- by slug.
  with cat as (
    select
      e.category as category,
      sum(e.amount) as total
    from expenses e
    where e.owner_user_id = p_user_id
      and e.status <> 'inactive'
      and e.expense_date >= p_start_date
      and e.expense_date <= v_end
    group by e.category
  ),
  totals as (select coalesce(sum(total), 0) as grand from cat)
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'category', c.category,
      'amount', c.total,
      'percentage', round((c.total / nullif(t.grand, 0) * 100)::numeric, 2)
    )
    order by c.total desc, c.category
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
    where e.owner_user_id = p_user_id
      and e.status <> 'inactive'
      and e.expense_date >= date_trunc('month', v_today) - interval '11 months'
    group by date_trunc('month', e.expense_date)
  ) exp on months.month_date = exp.expense_month;

  -- Period total.
  select coalesce(sum(e.amount), 0) into v_total_amount
  from expenses e
  where e.owner_user_id = p_user_id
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
    where e.owner_user_id = p_user_id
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

CREATE OR REPLACE FUNCTION public.get_financial_overview(p_user_id uuid, p_start_date date DEFAULT NULL::date, p_end_date date DEFAULT NULL::date, p_today date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  WHERE e.owner_user_id = p_user_id AND e.status <> 'inactive'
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
    JOIN public.rent_ledger_leases(p_user_id) ll ON true
    JOIN leases l ON l.id = ll.lease_id AND l.unit_id = e.unit_id
    WHERE e.owner_user_id = p_user_id AND e.unit_id IS NOT NULL
      AND e.status <> 'inactive'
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

CREATE OR REPLACE FUNCTION public.get_maintenance_analytics(user_id uuid, p_today date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_user_id uuid;
  v_result jsonb;
  v_total_requests integer;
  v_completed_requests integer;
  v_open_requests integer;
  v_avg_resolution_hours numeric;
  v_by_status jsonb;
  v_by_priority jsonb;
  v_total_cost numeric;
  v_costed_requests integer;
  v_monthly_cost jsonb;
  v_vendor_performance jsonb;
  v_trends jsonb;
BEGIN
  -- SECURITY: Verify caller owns the requested data
  IF user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  v_user_id := user_id;

  SELECT count(*) INTO v_total_requests
  FROM maintenance_requests
  WHERE owner_user_id = v_user_id;

  SELECT count(*) INTO v_completed_requests
  FROM maintenance_requests
  WHERE owner_user_id = v_user_id
    AND status = 'completed';

  SELECT count(*) INTO v_open_requests
  FROM maintenance_requests
  WHERE owner_user_id = v_user_id
    AND status = 'open';

  SELECT coalesce(
    extract(epoch FROM avg(completed_at - created_at) FILTER (WHERE completed_at IS NOT NULL)) / 3600,
    0
  ) INTO v_avg_resolution_hours
  FROM maintenance_requests
  WHERE owner_user_id = v_user_id;

  SELECT coalesce(
    jsonb_agg(jsonb_build_object('status', s, 'count', c)),
    '[]'::jsonb
  ) INTO v_by_status
  FROM (
    SELECT status AS s, count(*) AS c
    FROM maintenance_requests
    WHERE owner_user_id = v_user_id
    GROUP BY status
  ) sub;

  SELECT coalesce(
    jsonb_agg(jsonb_build_object('priority', pr, 'count', c)),
    '[]'::jsonb
  ) INTO v_by_priority
  FROM (
    SELECT priority AS pr, count(*) AS c
    FROM maintenance_requests
    WHERE owner_user_id = v_user_id
    GROUP BY priority
  ) sub;

  -- Spend: the owner's expenses on their maintenance requests, not
  -- soft-deleted, dated on or before today, as the expenses page and the
  -- statements read them (see the migration header). costed_requests: the
  -- requests with at least one.
  SELECT coalesce(sum(e.amount), 0), count(DISTINCT e.maintenance_request_id)::integer
  INTO v_total_cost, v_costed_requests
  FROM expenses e
  WHERE e.owner_user_id = v_user_id
    AND e.maintenance_request_id IS NOT NULL
    AND e.status <> 'inactive'
    AND e.expense_date <= v_today;

  -- The trailing 12 calendar months, oldest first, zero-filled.
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', v_today) - interval '11 months',
      date_trunc('month', v_today),
      interval '1 month'
    )::date AS month_start
  ),
  spend AS (
    SELECT date_trunc('month', e.expense_date)::date AS month_start, sum(e.amount) AS cost
    FROM expenses e
    WHERE e.owner_user_id = v_user_id
      AND e.maintenance_request_id IS NOT NULL
      AND e.status <> 'inactive'
      AND e.expense_date >= date_trunc('month', v_today) - interval '11 months'
      AND e.expense_date <= v_today
    GROUP BY date_trunc('month', e.expense_date)
  )
  SELECT jsonb_agg(jsonb_build_object(
      'month', to_char(m.month_start, 'YYYY-MM'),
      'cost', coalesce(s.cost, 0)
    ) ORDER BY m.month_start)
  INTO v_monthly_cost
  FROM months m LEFT JOIN spend s ON s.month_start = m.month_start;

  -- Spend by vendor (no vendor is NULL), largest first: jobs are the
  -- requests it was spent on.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'vendor_name', v.vendor_name,
      'total_spend', v.total_spend,
      'jobs', v.jobs
    ) ORDER BY v.total_spend DESC, v.vendor_name), '[]'::jsonb)
  INTO v_vendor_performance
  FROM (
    SELECT CASE WHEN nullif(btrim(e.vendor_name), '') IS NULL THEN NULL ELSE e.vendor_name END AS vendor_name,
      sum(e.amount) AS total_spend,
      count(DISTINCT e.maintenance_request_id)::integer AS jobs
    FROM expenses e
    WHERE e.owner_user_id = v_user_id
      AND e.maintenance_request_id IS NOT NULL
      AND e.status <> 'inactive'
      AND e.expense_date <= v_today
    GROUP BY 1
  ) v;

  -- Requests over the same 12 months: completed in each month, and open at
  -- its end (see the migration header for what cannot be placed in time).
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', v_today) - interval '11 months',
      date_trunc('month', v_today),
      interval '1 month'
    ) AS month_start
  )
  SELECT jsonb_agg(jsonb_build_object(
      'month', to_char(m.month_start, 'YYYY-MM'),
      'completed', (
        SELECT count(*)::integer FROM maintenance_requests mr
        WHERE mr.owner_user_id = v_user_id
          AND mr.status = 'completed'
          AND mr.completed_at >= m.month_start
          AND mr.completed_at < m.month_start + interval '1 month'),
      'pending', (
        SELECT count(*)::integer FROM maintenance_requests mr
        WHERE mr.owner_user_id = v_user_id
          AND mr.status <> 'cancelled'
          AND mr.created_at < m.month_start + interval '1 month'
          AND NOT (mr.status = 'completed'
                   AND coalesce(mr.completed_at < m.month_start + interval '1 month', true))),
      'avg_resolution_hours', (
        SELECT round((extract(epoch FROM avg(mr.completed_at - mr.created_at)) / 3600)::numeric, 2)
        FROM maintenance_requests mr
        WHERE mr.owner_user_id = v_user_id
          AND mr.status = 'completed'
          AND mr.completed_at >= m.month_start
          AND mr.completed_at < m.month_start + interval '1 month')
    ) ORDER BY m.month_start)
  INTO v_trends
  FROM months m;

  v_result := jsonb_build_object(
    'total_requests', v_total_requests,
    'open_requests', v_open_requests,
    'avg_resolution_hours', v_avg_resolution_hours,
    'total_cost', v_total_cost,
    'average_cost', CASE WHEN v_costed_requests > 0
      THEN round(v_total_cost / v_costed_requests, 2)
      ELSE NULL END,
    'costed_requests', v_costed_requests,
    'avgResolutionTime', v_avg_resolution_hours / 24,
    'completionRate', CASE
      WHEN v_total_requests > 0
      THEN round((v_completed_requests::decimal / v_total_requests::decimal) * 100, 2)
      ELSE 0
    END,
    'priorityBreakdown', (
      SELECT jsonb_build_object(
        'low',    coalesce(sum(CASE WHEN priority = 'low'    THEN 1 ELSE 0 END), 0),
        'normal', coalesce(sum(CASE WHEN priority = 'normal' THEN 1 ELSE 0 END), 0),
        'high',   coalesce(sum(CASE WHEN priority = 'high'   THEN 1 ELSE 0 END), 0),
        'urgent', coalesce(sum(CASE WHEN priority = 'urgent' THEN 1 ELSE 0 END), 0)
      )
      FROM maintenance_requests WHERE owner_user_id = v_user_id
    ),
    'by_status', v_by_status,
    'by_priority', v_by_priority,
    'monthly_cost', v_monthly_cost,
    'vendor_performance', v_vendor_performance,
    'trendsOverTime', v_trends
  );

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_property_performance_analytics(p_user_id uuid, p_property_id uuid DEFAULT NULL::uuid, p_timeframe text DEFAULT '30d'::text, p_limit integer DEFAULT NULL::integer, p_today date DEFAULT CURRENT_DATE)
 RETURNS TABLE(property_id uuid, property_name text, occupancy_rate numeric, total_revenue numeric, total_expenses numeric, net_income numeric, timeframe text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today date := public.owner_local_day(p_today);
  v_days integer; v_start_date date; v_end_date date;
  -- An explicit range lists the soft-deleted properties with activity in it.
  v_range boolean := false;
BEGIN
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;
  -- The window (see the header): an explicit range, or a trailing one.
  IF p_timeframe ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.\.[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    v_start_date := split_part(p_timeframe, '..', 1)::date;
    v_end_date := split_part(p_timeframe, '..', 2)::date;
    v_range := true;
    IF v_start_date > v_end_date THEN
      RAISE EXCEPTION 'Invalid timeframe %: it starts after it ends', p_timeframe
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_days := CASE p_timeframe WHEN '7d' THEN 7 WHEN '30d' THEN 30 WHEN '90d' THEN 90
      WHEN '180d' THEN 180 WHEN '365d' THEN 365 ELSE 30 END;
    v_start_date := v_today - v_days;
    v_end_date := v_today;
  END IF;
  RETURN QUERY
  WITH
  -- Rent received (see the header): the receipts rent_ledger_receipts counts,
  -- received in the window, signed, by property.
  property_receipts AS (
    SELECT lr.property_id AS prop_id, SUM(lr.amount)::numeric AS received
    FROM public.rent_ledger_receipts(p_user_id) lr
    WHERE lr.received_date >= v_start_date AND lr.received_date <= v_end_date
    GROUP BY lr.property_id
  ),
  -- Each of the owner's properties' expenses dated in the window, and how
  -- many there are (whatever the property's status: THE PROPERTY LIST picks).
  property_expenses AS (
    SELECT p.id AS prop_id, COALESCE(SUM(e.amount), 0)::numeric AS expenses,
      COUNT(e.id) AS expense_count
    FROM properties p
    LEFT JOIN expenses e ON e.property_id = p.id AND e.owner_user_id = p_user_id
      AND e.status <> 'inactive'
      AND e.expense_date >= v_start_date AND e.expense_date <= v_end_date
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
    GROUP BY p.id
  ),
  -- THE PROPERTY LIST (see the header): not soft-deleted, or, for an
  -- explicit range, soft-deleted with a receipt or an expense in it.
  listed_properties AS (
    SELECT p.id AS prop_id
    FROM properties p
    LEFT JOIN property_expenses pe ON pe.prop_id = p.id
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
      AND (p.status <> 'inactive'
        OR (v_range AND (EXISTS (SELECT 1 FROM property_receipts pr WHERE pr.prop_id = p.id)
                         OR pe.expense_count > 0)))
  ),
  property_units AS (
    SELECT p.id AS prop_id, p.name AS prop_name, u.id AS unit_id, u.status AS unit_status
    FROM listed_properties lp JOIN properties p ON p.id = lp.prop_id
    LEFT JOIN units u ON u.property_id = p.id
  ),
  property_occupancy AS (
    SELECT pu.prop_id, pu.prop_name,
      COALESCE(ROUND((COUNT(*) FILTER (WHERE pu.unit_status = 'occupied')::numeric /
        NULLIF(COUNT(*) FILTER (WHERE pu.unit_status IS DISTINCT FROM 'inactive')::numeric, 0)) * 100, 2), 0) AS occ_rate
    FROM property_units pu GROUP BY pu.prop_id, pu.prop_name
  )
  SELECT po.prop_id, po.prop_name, po.occ_rate,
    COALESCE(pr.received, 0)::numeric AS total_revenue,
    COALESCE(pe.expenses, 0) AS total_expenses,
    (COALESCE(pr.received, 0) - COALESCE(pe.expenses, 0))::numeric AS net_income,
    to_char(v_start_date, 'YYYY-MM-DD') || '/' || to_char(v_end_date, 'YYYY-MM-DD') AS timeframe
  FROM property_occupancy po
  LEFT JOIN property_expenses pe ON pe.prop_id = po.prop_id
  LEFT JOIN property_receipts pr ON pr.prop_id = po.prop_id
  ORDER BY po.prop_name LIMIT p_limit;
END;
$function$;
