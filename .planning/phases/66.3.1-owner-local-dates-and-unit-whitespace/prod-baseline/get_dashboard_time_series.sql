CREATE OR REPLACE FUNCTION public.get_dashboard_time_series(p_user_id uuid, p_metric_name text, p_days integer DEFAULT 30)
 RETURNS TABLE(date text, value numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_date date;
BEGIN
  -- SECURITY: Verify caller owns the requested data
  IF p_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  FOR v_date IN
    SELECT generate_series(current_date - (p_days - 1), current_date, '1 day'::interval)::date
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
$function$
