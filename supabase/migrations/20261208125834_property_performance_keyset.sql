-- Property performance keyset pages (phase 66.4, PR #1156 review cycle 8).
-- Migration M12, after M11 _storage_cleanup_queue. It changes no earlier
-- file; it replaces get_property_performance_analytics, starting from its
-- live body (M4 _expense_readers', md5(prosrc)
-- 888ade9863f43076516d449ed2366c91 in production on 2026-12-07).
--
-- S. Every reader that needs all of an owner's properties pages the
--    function with PostgREST filters over its output: `.gt("property_id",
--    afterId).order("property_id").limit(1000)` on the RPC
--    (fetchEveryPropertyPerformanceRow on the year-end page, and
--    loadEveryPropertyRow in _shared/tax-year-reports.ts for export-report
--    and generate-pdf). PostgREST applies them after the function returns,
--    so each page computed every property of the owner, receipts and
--    expenses included, to keep 1000 of them.
--
--    The function now pages itself. Two trailing parameters:
--      - p_keyset boolean DEFAULT false: the rows come by property_id, at
--        most p_limit (NULL: every row), and only after p_after_property_id
--        when it is given.
--      - p_after_property_id uuid DEFAULT NULL: the keyset cursor, the last
--        property_id of the page before. Without p_keyset it is refused
--        with 22023, so a cursor is never silently ignored.
--    The cursor filters THE PROPERTY LIST (listed_properties) where the
--    body already filters it by p_property_id, and the list takes its first
--    p_limit properties by id there: each listed property is exactly one
--    row of the result (property_occupancy groups its units by property;
--    the expense and receipt joins are one row per property), so the page
--    is decided before the units, the occupancy, the expense sums and the
--    joins are computed. For that the list asks whether a soft-deleted
--    property has an expense in an explicit range with EXISTS, and
--    property_expenses, which held every property's sum and count before
--    the list, now sums the listed properties' expenses after it: the same
--    rows, the same figures (an expense count above 0 is an expense that
--    EXISTS). property_receipts is not filtered: rent_ledger_receipts is
--    not inlined (it pins its search_path) and reads every receipt of the
--    owner once per call either way.
--
--    Without p_keyset the body is unchanged: the same property list, the
--    same figures, ORDER BY the property's name, LIMIT p_limit (the final
--    ORDER BY reads CASE WHEN p_keyset ... ELSE prop_name END, then a NULL;
--    the property list's ORDER BY and LIMIT are NULL). Everything else is
--    verbatim but THE PROPERTY LIST and property_expenses above: the guard,
--    the window, the other CTEs, every figure.
--
--    A new trailing parameter changes the signature, so the old
--    5-argument function is dropped and the 7-argument one created in this
--    file, with the old ACL (EXECUTE for authenticated and service_role,
--    none for PUBLIC or anon) and the old comment, which gains one sentence
--    on the keyset pages; its total_expenses says the property's expenses,
--    not its maintenance expenses (M1 records any property cost). Every caller passes named arguments (supabase-js
--    rpc, the replay fixtures' named or leading positional arguments), and
--    the two new ones default, so an existing call resolves to the new
--    function and reads what it read. PostgREST reloads its schema cache on
--    the DDL (pgrst_ddl_watch).
--
-- Rollout: apply before the client and the Edge Functions of the same PR
-- ship. Both page with p_keyset, p_limit and p_after_property_id: the
-- client's fetchEveryPropertyPerformanceRow (the year-end report, the
-- property reports, the analytics page's property performance) and
-- export-report and generate-pdf (_shared/tax-year-reports.ts). Against the
-- 5-argument function those calls name no function PostgREST knows
-- (PGRST202) and those pages fail, so this migration goes first, and is not
-- rolled back while that client is live. The Edge Functions deployed before
-- it keep paging with PostgREST filters over the default call, which works
-- against either function. Applied 2026-12-08, before the PR merged.
--
-- After apply: md5(prosrc) against this file, the ACL
-- {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres},
-- the comment, and no 5-argument overload left.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

drop function public.get_property_performance_analytics(uuid, uuid, text, integer, date);

CREATE FUNCTION public.get_property_performance_analytics(p_user_id uuid, p_property_id uuid DEFAULT NULL::uuid, p_timeframe text DEFAULT '30d'::text, p_limit integer DEFAULT NULL::integer, p_today date DEFAULT CURRENT_DATE, p_keyset boolean DEFAULT false, p_after_property_id uuid DEFAULT NULL::uuid)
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
  -- Rent received (see the header): the receipts rent_ledger_receipts counts,
  -- received in the window, signed, by property.
  property_receipts AS (
    SELECT lr.property_id AS prop_id, SUM(lr.amount)::numeric AS received
    FROM public.rent_ledger_receipts(p_user_id) lr
    WHERE lr.received_date >= v_start_date AND lr.received_date <= v_end_date
    GROUP BY lr.property_id
  ),
  -- THE PROPERTY LIST (see the header): not soft-deleted, or, for an
  -- explicit range, soft-deleted with a receipt or an expense in it.
  listed_properties AS (
    SELECT p.id AS prop_id
    FROM properties p
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
      AND (p.status <> 'inactive'
        OR (v_range AND (EXISTS (SELECT 1 FROM property_receipts pr WHERE pr.prop_id = p.id)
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
  'Per-property performance (p_property_id for one; ordered by name; p_limit rows, NULL for all): for a trailing window the owner''s properties that are not inactive; for an explicit range those and every inactive (soft-deleted) one with a receipt or an expense in the range (the row does not say which: read properties.status). occupancy_rate: occupied units over units not inactive, in percent. total_revenue: rent received, the receipts rent_ledger_receipts counts (owner-scoped on receipt and lease, inactive leases skipped) on the property''s leases (through the lease''s unit) received in the window, signed so reversals net; dollars. total_expenses: the property''s expenses dated in the window (any property cost, maintenance or not). net_income: total_revenue - total_expenses. timeframe: the window computed, ''YYYY-MM-DD/YYYY-MM-DD'', both days included. p_timeframe: ''7d''/''30d''/''90d''/''180d''/''365d'' (trailing, ending today) or ''YYYY-MM-DD..YYYY-MM-DD'' (inclusive; refused with 22023 when it starts after it ends); anything else is 30 days. Guards p_user_id against auth.uid(); service_role (auth.uid() NULL) passes the guard. Keyset pages: with p_keyset true the rows come by property_id, only those after p_after_property_id when it is given, at most p_limit, and each page computes only its own properties; p_after_property_id without p_keyset is refused with 22023.';

revoke all on function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) from public, anon, authenticated;
grant execute on function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) to authenticated, service_role;
