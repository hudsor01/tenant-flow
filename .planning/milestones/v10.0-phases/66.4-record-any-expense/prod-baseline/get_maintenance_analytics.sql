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
  JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
  WHERE mr.owner_user_id = v_user_id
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
    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
    WHERE mr.owner_user_id = v_user_id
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

  -- Spend by vendor, as get_expense_summary names it (no vendor is NULL),
  -- largest first: jobs are the requests it was spent on.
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
    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
    WHERE mr.owner_user_id = v_user_id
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
$function$

