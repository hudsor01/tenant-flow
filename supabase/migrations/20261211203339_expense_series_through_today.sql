-- =============================================================================
-- Phase 66.4 review cycle 22: the monthly expense series ends today
-- =============================================================================
-- An expense may be dated after today (only a recurring entry's date is
-- bounded, by its rule). get_expense_summary's period total and categories
-- stop at the period's end (today when none is given), and
-- get_maintenance_analytics's monthly series stops at today, but two monthly
-- expense series did not:
--   - get_expense_summary.monthly_totals (and monthly_average, read from it)
--     read every expense from 11 months back with no upper bound, so this
--     month's bar counted an expense dated later this month while next
--     month's never appears: on the Expense Report the "last 12 months"
--     average and the dashboard's bar for this month disagreed with the year
--     to date total beside them.
--   - calculate_monthly_metrics read each month whole, the same way.
-- Each now reads expenses dated on or before the owner's day (v_today), as
-- get_maintenance_analytics does. Both bodies are production's with only
-- that bound added; CREATE OR REPLACE keeps their privileges. No table,
-- grant, policy or job changes.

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
  -- series, NOT the selected period - through today: an expense dated later
  -- is not counted yet.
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
      and e.expense_date <= v_today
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
  -- The trailing 12 months through today: an expense dated later is not
  -- counted yet.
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
      AND e.expense_date <= v_today
  ) exp ON true;
  RETURN v_result;
END;
$function$;
