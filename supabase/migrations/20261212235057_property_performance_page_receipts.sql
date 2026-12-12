-- =============================================================================
-- Phase 66.4 review cycle 34: a keyset page sums its own properties' rent
-- =============================================================================
-- get_property_performance_analytics (20261208125834, comment 20261212004927)
-- summed rent received over the window for every property of the owner on
-- each keyset page, through rent_ledger_receipts(p_user_id), which reads all
-- of the owner's receipts: an owner with several pages of properties read
-- every receipt once per page.
--
-- rent_ledger_receipts_of_properties is rent_ledger_receipts for some
-- properties and dates, read from those properties' units through their
-- leases to the receipts, each step by its index. The function now sums
-- the listed (page's) properties' receipts only, and the inactive-property
-- check of an explicit range reads each soft-deleted property's own
-- receipts. The rest of its body is production's; its comment is M20's
-- with the keyset sentence restated.
--
-- No table, grant (the function's), policy or job changes; the new function,
-- like the ledger helpers it mirrors, is executable by no role but its owner.

-- -----------------------------------------------------------------------------
-- 1. The ledger receipts of some properties
-- -----------------------------------------------------------------------------
create function public.rent_ledger_receipts_of_properties(
  p_owner_id uuid,
  p_property_ids uuid[],
  p_from date,
  p_to date
)
returns table(lease_id uuid, charge_id uuid, received_date date, amount numeric, property_id uuid)
language sql
stable
set search_path to 'public'
as $function$
  -- rent_ledger_receipts (each receipt of the owner's, on a lease of theirs
  -- that is not inactive, with the property of the lease's unit), for these
  -- properties and dates only: read from the properties' units, through
  -- their leases, to the receipts, each step by its index.
  select rr.lease_id, rr.charge_id, rr.received_date, rr.amount, u.property_id
  from units u
  join leases l on l.unit_id = u.id
  join rent_receipts rr on rr.lease_id = l.id
  where u.property_id = any(p_property_ids)
    and l.owner_user_id = p_owner_id
    and l.lease_status <> 'inactive'
    and rr.owner_user_id = p_owner_id
    and rr.received_date >= p_from
    and rr.received_date <= p_to;
$function$;

comment on function public.rent_ledger_receipts_of_properties(uuid, uuid[], date, date) is
  'Private helper of get_property_performance_analytics: rent_ledger_receipts(p_owner_id) for the receipts of p_property_ids received from p_from to p_to (both included), with the same rules as rent_ledger_leases and rent_ledger_receipts (the receipts that carry the owner''s id, on the owner''s leases that are not soft-deleted, with the property the lease''s unit is on), read from the properties'' units through their leases to the receipts by index; a change to those rules changes this too. A receipt on a lease with no unit has no property, so it is in no property''s receipts here. No client role may execute it.';

revoke all on function public.rent_ledger_receipts_of_properties(uuid, uuid[], date, date) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Property performance: each page's own receipts
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_property_performance_analytics(p_user_id uuid, p_property_id uuid DEFAULT NULL::uuid, p_timeframe text DEFAULT '30d'::text, p_limit integer DEFAULT NULL::integer, p_today date DEFAULT CURRENT_DATE, p_keyset boolean DEFAULT false, p_after_property_id uuid DEFAULT NULL::uuid)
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
  -- A keyset page (see the header): p_after_property_id only with p_keyset.
  IF p_after_property_id IS NOT NULL AND p_keyset IS NOT TRUE THEN
    RAISE EXCEPTION 'p_after_property_id is a keyset cursor: pass p_keyset true with it'
      USING ERRCODE = '22023';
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
  -- THE PROPERTY LIST (see the header): not soft-deleted, or, for an
  -- explicit range, soft-deleted with a receipt or an expense in it. A
  -- soft-deleted property's receipts are read for it alone.
  listed_properties AS (
    SELECT p.id AS prop_id
    FROM properties p
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
      AND (p.status <> 'inactive'
        OR (v_range AND (EXISTS (SELECT 1
                                 FROM public.rent_ledger_receipts_of_properties(
                                   p_user_id, ARRAY[p.id], v_start_date, v_end_date))
                         OR EXISTS (SELECT 1 FROM expenses e
                                    WHERE e.property_id = p.id AND e.owner_user_id = p_user_id
                                      AND e.status <> 'inactive'
                                      AND e.expense_date >= v_start_date
                                      AND e.expense_date <= v_end_date))))
      AND (p_after_property_id IS NULL OR p.id > p_after_property_id)
    -- A keyset page: the first p_limit properties by id. One row each below.
    ORDER BY CASE WHEN p_keyset IS TRUE THEN p.id END
    LIMIT CASE WHEN p_keyset IS TRUE THEN p_limit END
  ),
  -- Rent received (see the header): the listed properties' receipts
  -- rent_ledger_receipts counts, received in the window, signed, by property.
  property_receipts AS (
    SELECT lr.property_id AS prop_id, SUM(lr.amount)::numeric AS received
    FROM public.rent_ledger_receipts_of_properties(
      p_user_id, ARRAY(SELECT lp.prop_id FROM listed_properties lp),
      v_start_date, v_end_date) lr
    GROUP BY lr.property_id
  ),
  -- Each listed property's expenses dated in the window.
  property_expenses AS (
    SELECT lp.prop_id, COALESCE(SUM(e.amount), 0)::numeric AS expenses
    FROM listed_properties lp
    LEFT JOIN expenses e ON e.property_id = lp.prop_id AND e.owner_user_id = p_user_id
      AND e.status <> 'inactive'
      AND e.expense_date >= v_start_date AND e.expense_date <= v_end_date
    GROUP BY lp.prop_id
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
  ORDER BY CASE WHEN p_keyset IS TRUE THEN NULL ELSE po.prop_name END,
    CASE WHEN p_keyset IS TRUE THEN po.prop_id END
  LIMIT p_limit;
END;
$function$;

comment on function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) is
  'Per-property performance (p_property_id for one; ordered by name; p_limit rows, NULL for all): for a trailing window the owner''s properties that are not inactive; for an explicit range those and every inactive (soft-deleted) one with a receipt or an expense in the range (the row does not say which: read properties.status). occupancy_rate: occupied units over units not inactive, in percent. total_revenue: rent received, the receipts rent_ledger_receipts counts (owner-scoped on receipt and lease, inactive leases skipped) on the property''s leases (through the lease''s unit) received in the window, signed so reversals net; dollars. total_expenses: the property''s expenses dated in the window (any property cost, maintenance or not). net_income: total_revenue - total_expenses. timeframe: the window computed, ''YYYY-MM-DD/YYYY-MM-DD'', both days included. p_timeframe: ''7d''/''30d''/''90d''/''180d''/''365d'' (trailing, ending today) or ''YYYY-MM-DD..YYYY-MM-DD'' (inclusive; refused with 22023 when it starts after it ends); anything else is 30 days. Guards p_user_id against auth.uid(); service_role (auth.uid() NULL) passes the guard. Keyset pages: with p_keyset true the rows come by property_id, only those after p_after_property_id when it is given, at most p_limit; each page computes occupancy, expenses and rent received for its own properties only (rent_ledger_receipts_of_properties), and the inactive-property check reads each inactive property''s own receipts; p_after_property_id without p_keyset is refused with 22023.';
