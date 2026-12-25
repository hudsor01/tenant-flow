-- Security deposit totals as of a date (phase 66.6 plan 03, DEP-04), for the
-- balance sheet, the income statement and the cash flow. Dollars, each net of
-- its reversals, over the caller's leases that are not inactive: the leases
-- the rent ledger's own totals count (rent_ledger_leases).
--
-- appliedToRent is the deductions for rent owed. Each also posted a receipt on
-- its date, so the ledger already counts that money as received; `kept` is
-- every other deduction. Held is received - kept - appliedToRent - returned.
--
-- SECURITY INVOKER: row level security limits both tables to the caller.
create function public.get_deposit_totals(p_as_of date)
returns jsonb
language sql
stable
set search_path to ''
as $function$
  select jsonb_build_object(
    'received', coalesce(sum(e.amount) filter (where e.kind = 'received'), 0),
    'kept', coalesce(-sum(e.amount) filter (
      where e.kind = 'deduction' and e.reason <> 'unpaid_rent'), 0),
    'appliedToRent', coalesce(-sum(e.amount) filter (
      where e.reason = 'unpaid_rent'), 0),
    'returned', coalesce(-sum(e.amount) filter (where e.kind = 'returned'), 0)
  )
  from public.deposit_entries e
  join public.leases l on l.id = e.lease_id
  where e.owner_user_id = (select auth.uid())
    and l.owner_user_id = (select auth.uid())
    and l.lease_status <> 'inactive'
    and e.entry_date <= p_as_of;
$function$;

comment on function public.get_deposit_totals(date) is
  'The caller''s security deposits received, kept, applied to rent and returned on or before a date, in dollars, net of reversals.';

revoke all on function public.get_deposit_totals(date) from public, anon, authenticated;
grant execute on function public.get_deposit_totals(date) to authenticated;
