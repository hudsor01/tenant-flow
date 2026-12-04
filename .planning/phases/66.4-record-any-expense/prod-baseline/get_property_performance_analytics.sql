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
    FROM properties p LEFT JOIN units u ON u.property_id = p.id
    LEFT JOIN maintenance_requests mr ON mr.unit_id = u.id AND mr.owner_user_id = p_user_id
    LEFT JOIN expenses e ON e.maintenance_request_id = mr.id AND e.status <> 'inactive'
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
$function$

