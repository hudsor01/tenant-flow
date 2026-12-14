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
$function$

