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
    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id
    WHERE mr.owner_user_id = p_user_id AND e.status <> 'inactive'
      AND date_trunc('month', e.expense_date) = months.month_date
  ) exp ON true;
  RETURN v_result;
END;
$function$

