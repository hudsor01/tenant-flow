-- =============================================================================
-- Phase 66.4 review cycle 25: what a keyset page of property performance reads
-- =============================================================================
-- get_property_performance_analytics' comment (20261208125834) said each
-- keyset page "computes only its own properties". Occupancy and expenses are
-- computed for the page's properties only, but rent received
-- (property_receipts) is summed over the window for every property on each
-- page: the property list reads it to list an inactive property with a
-- receipt in an explicit range, so it is computed before the page is known.
-- The comment now says so. Comment only: the function body, grants and
-- signature are unchanged.

comment on function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) is
  'Per-property performance (p_property_id for one; ordered by name; p_limit rows, NULL for all): for a trailing window the owner''s properties that are not inactive; for an explicit range those and every inactive (soft-deleted) one with a receipt or an expense in the range (the row does not say which: read properties.status). occupancy_rate: occupied units over units not inactive, in percent. total_revenue: rent received, the receipts rent_ledger_receipts counts (owner-scoped on receipt and lease, inactive leases skipped) on the property''s leases (through the lease''s unit) received in the window, signed so reversals net; dollars. total_expenses: the property''s expenses dated in the window (any property cost, maintenance or not). net_income: total_revenue - total_expenses. timeframe: the window computed, ''YYYY-MM-DD/YYYY-MM-DD'', both days included. p_timeframe: ''7d''/''30d''/''90d''/''180d''/''365d'' (trailing, ending today) or ''YYYY-MM-DD..YYYY-MM-DD'' (inclusive; refused with 22023 when it starts after it ends); anything else is 30 days. Guards p_user_id against auth.uid(); service_role (auth.uid() NULL) passes the guard. Keyset pages: with p_keyset true the rows come by property_id, only those after p_after_property_id when it is given, at most p_limit; each page computes occupancy and expenses for its own properties only, while rent received is summed over the window for every property on each page (the inactive-property check reads it); p_after_property_id without p_keyset is refused with 22023.';
