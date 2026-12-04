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
$function$

