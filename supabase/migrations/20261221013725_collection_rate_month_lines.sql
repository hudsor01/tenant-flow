-- Collection rate from the month's ledger lines (pre-campaign fix P0-2,
-- 2026-12-20).
--
-- THE DEFECT. The Dashboard's Collection rate tile read 100.4% "Excellent"
-- on the demo account while the Rent Roll for the same month showed
-- $23,125.00 received of $24,025.00 charged (96.3%). The live
-- get_collection_rate (20261213164542_collection_rate_tracking_month, its
-- md5(prosrc) 780c1c70661f7cc2a7e90aac908d9ca8 in production on
-- 2026-12-20) divided two figures drawn over different obligations:
--   - collected summed every receipt RECEIVED in the month, whatever it
--     paid: a December payment of a November rent line, the payments of an
--     opening-balance line, a voided line's receipt and a reversal's
--     negation all counted, and a prepayment dated the month before did not;
--   - scheduled summed the tracked leases' rent_amount, so a month whose
--     rent sits in an opening line counted that rent, the late fees, manual
--     charges and credits due in the month did not count, and a lease on a
--     soft-deleted unit or property counted;
--   - nothing capped a line or the rate, so the rate could pass 100.
-- The demo tile's 100.4% fits (23,125 + 600 + 700 + 750) over a
-- denominator of about $25,075 (any from $25,063 to $25,087 rounds there),
-- an inference the pre-apply tie-out confirms.
--
-- THE RULE: one definition for the tile, the /reports strip and the Rent
-- Roll. public.get_rent_roll already builds the month: its Charged is the
-- month's non-voided, non-opening lines on tracked leases (credits
-- subtracting) on live units and properties, and its Received is what was
-- paid toward those lines, matched by charge_id, whatever the receipt's
-- date. This file adds one total to the roll, Collected: each of those
-- lines' payments capped at the line's amount (a credit, or a line whose
-- payments net below zero, adds nothing). get_collection_rate becomes a
-- reader of the roll's totals and reads no table itself:
--   scheduled = greatest(totals.charged, 0)
--   collected = least(totals.collected, scheduled)
--   rate      = round(collected / scheduled * 100, 1), and 0 when scheduled
--               is 0, so always from 0 to 100
--   tracked_leases, untracked_leases = the roll's lease counts for the
--               month, so the tile can say "Not enough data" when fewer than
--               80% of the month's leases have tracking on
--               (src/lib/ledger/collection-coverage.ts).
-- On the demo account the roll shows Charged 24,025.00 and Received
-- 23,125.00 for December 2026; with no December line overpaid, Collected is
-- 23,125.00 as well, so the tile reads round(23125 / 24025 * 100, 1) = 96.3.
--
-- A DECISION THIS REVERSES. 20261213164542 (dashboard visual QA 2026-12-13)
-- made the month tracking starts count the lease's rent "through the opening
-- balance", so that an owner who had just started tracking and recorded a
-- payment did not see "0%" and "Start tracking". Under this file that month
-- counts only the lines due in it: when its rent sits in the opening line,
-- the lease adds $0 due, and a payment of the opening line is not in the
-- rate. The Rent Roll has always shown that month this way (Charged $0, the
-- opening line in Earlier balance), and the tile now says "Not enough data"
-- or "No rent due on tracked leases this month" there instead of "Start
-- tracking". Kept, because the owner's rule (fix list P0-2) is one
-- definition shared with the Rent Roll, capped, never above 100%. Rejected:
-- keep counting rent_amount for the tracking month, which keeps a second
-- definition and the demo's mismatch (Oak Ridge Unit A's December rent sits
-- in its opening line: in the old denominator, in no month of the roll). The fix
-- for that month is P1-10: record the tracking month's rent as that month's
-- charge rather than inside the opening balance.
--
-- WHAT ELSE CHANGES. Every owner's tile and /reports strip move with it:
-- late fees, manual charges and credits due in the month count, a lease on a
-- soft-deleted unit or property drops out, late payments of earlier months
-- and payments of opening lines drop out, a prepayment dated the month
-- before counts, and an overpaid line counts only its amount, so the strip's
-- Collected can read below the Rent Roll's Received for the same month. The
-- cap is per line: a lease's $50 overpaid rent beside its open $50 late fee
-- reads below 100% while the roll shows that lease's month balance as $0.
-- Analytics and Financial "Collected" stay cash by received_date
-- (get_revenue_trends_optimized and its readers), unchanged. The Rent Roll's
-- rows, subtotals and figures are unchanged: only a totals key is added,
-- which the roll's mapper (z.object) drops.
--
-- SHAPE. get_rent_roll keeps its signature (CREATE OR REPLACE keeps its ACL)
-- and production's body (md5(prosrc) 12ce726693e619ea4fb2ca0b0a495a58, the
-- text of 20261216041057_rent_late_followups) with five lines added: the
-- lease's Collected, the column in both branches of roll_rows, the total and
-- its jsonb key. Its revoke, grant and comment are restated, the comment
-- with one sentence added. get_collection_rate returns two more columns,
-- which CREATE OR REPLACE cannot do, so it is dropped and created. Its
-- arguments and defaults, STABLE, SECURITY DEFINER, search_path, the
-- owner_local_day month default and v_pct are production's; the guard is now
-- null-safe (is distinct from), so a caller with no user is refused here and
-- not only by get_rent_roll. It stays SECURITY DEFINER because
-- owner_local_day has no authenticated EXECUTE; get_rent_roll filters every
-- read by (select auth.uid()). DROP + CREATE grants EXECUTE to PUBLIC (and,
-- on a stack whose function default privileges grant it, to anon,
-- authenticated and service_role), so it is revoked from public, anon,
-- authenticated and service_role and granted to authenticated: exactly
-- production's ACL, {postgres=X/postgres,authenticated=X/postgres} (read
-- 2026-12-20). DROP removes the comment, which is created again.
--
-- BEFORE APPLYING (production, read-only):
--   select md5(prosrc) from pg_proc where oid = 'public.get_rent_roll(date,date)'::regprocedure;
--     12ce726693e619ea4fb2ca0b0a495a58
--   select md5(prosrc) from pg_proc where oid = 'public.get_collection_rate(uuid,date,date)'::regprocedure;
--     780c1c70661f7cc2a7e90aac908d9ca8
--   select oid::regprocedure from pg_proc where prosrc ilike '%get_collection_rate%' and proname <> 'get_collection_rate';
--     no rows
--   select jobname from cron.job where command ilike '%get_collection_rate%';
--     no rows
--   select classid::regclass, objid from pg_depend where refobjid = 'public.get_collection_rate(uuid,date,date)'::regprocedure;
--     no rows
--   select proacl from pg_proc where oid = 'public.get_collection_rate(uuid,date,date)'::regprocedure;
--     {postgres=X/postgres,authenticated=X/postgres}
-- After applying, each new body's md5(prosrc) equals this file's text
-- between its $function$ markers, and the proacl of both functions reads as
-- it did before.
--
-- ROLLBACK: rollbacks/20261221013725_collection_rate_month_lines.rollback.sql restores
-- both functions, their grants and their comments as production had them.
-- Revert and deploy the frontend first: its mapper requires the two counts
-- and refuses a rate above 100, so a database rolled back under it turns
-- every tile "Unavailable" and empties the /reports strip.
--
-- Pure ASCII.

create or replace function public.get_rent_roll(p_month date, p_today date default current_date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_owner uuid := (select auth.uid());
  v_month date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_result jsonb;
begin
  if v_owner is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if p_month is null then
    raise exception 'p_month is required' using errcode = '22023';
  end if;

  with
  owned_units as (
    select u.id as unit_id,
           u.property_id,
           u.unit_number,
           (substring(btrim(u.unit_number) from '^[0-9]+'))::numeric as unit_sort
      from public.units u
      join public.properties p
        on p.id = u.property_id
       and p.owner_user_id = v_owner
       and p.status <> 'inactive'
     where u.owner_user_id = v_owner
       and u.status <> 'inactive'
  ),
  month_leases as (
    select l.id as lease_id,
           l.unit_id,
           l.lease_status,
           l.start_date,
           l.rent_amount,
           l.grace_period_days,
           (l.ledger_start_date is not null and l.ledger_start_date <= v_end) as tracked,
           coalesce(
             nullif(btrim(t.name), ''),
             nullif(btrim(concat_ws(' ', t.first_name, t.last_name)), '')
           ) as tenant_name
      from public.leases l
      join owned_units ou on ou.unit_id = l.unit_id
      left join public.tenants t
        on t.id = l.primary_tenant_id
       and t.owner_user_id = v_owner
     where l.owner_user_id = v_owner
       and l.lease_status not in ('draft', 'pending_signature', 'inactive')
       and l.start_date <= v_end and (l.end_date is null or l.end_date >= v_month)
  ),
  charge_base as (
    select c.id,
           c.lease_id,
           c.type,
           c.amount,
           ml.grace_period_days,
           c.due_date,
           coalesce(c.due_date, c.period_start, c.created_at::date) as due,
           (c.reverses_id is not null or exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = v_owner)) as voided,
           (select sum(rr.amount)
              from public.rent_receipts rr
             where rr.charge_id = c.id
               and rr.owner_user_id = v_owner) as paid
      from public.rent_charges c
      join month_leases ml on ml.lease_id = c.lease_id and ml.tracked
     where c.owner_user_id = v_owner
  ),
  -- x.due places a line in a month (Charged, Earlier balance, and the D-28
  -- bound of lines due by the month's end); the late test and the late date
  -- read the raw x.due_date, so a line with no due date is never late, as in
  -- get_lease_ledger_summary (D-05).
  charges as (
    select x.lease_id,
           x.amount,
           x.paid,
           (not x.voided and x.type <> 'opening' and x.due between v_month and v_end) as month_line,
           (not x.voided and ((x.type = 'opening' and x.due <= v_end) or (x.type <> 'opening' and x.due < v_month))) as earlier_line,
           case when x.due <= v_end and public.rent_charge_is_late(x.type, x.voided, x.due_date, x.grace_period_days, x.amount, x.paid, v_today) then x.due_date + greatest(coalesce(x.grace_period_days, 0), 0) end as late_on
      from charge_base x
  ),
  lease_figures as (
    select ml.lease_id,
           coalesce(sum(c.amount) filter (where c.month_line), 0) as charged,
           coalesce(sum(c.paid) filter (where c.month_line), 0) as received,
           coalesce(sum(least(greatest(coalesce(c.paid, 0), 0), c.amount)) filter (where c.month_line and c.amount > 0), 0) as collected,
           coalesce(sum(c.amount - coalesce(c.paid, 0)) filter (where c.earlier_line), 0) as earlier_balance,
           coalesce(bool_or(c.month_line), false) as has_month_charge,
           v_today - min(c.late_on) as days_late
      from month_leases ml
      left join charges c on c.lease_id = ml.lease_id
     group by ml.lease_id
  ),
  roll_rows as (
    select ou.property_id,
           ou.unit_id,
           ou.unit_number,
           ou.unit_sort,
           'lease'::text as kind,
           ml.lease_id,
           ml.lease_status,
           ml.tenant_name,
           ml.rent_amount,
           ml.tracked,
           ml.start_date,
           lf.charged,
           lf.received,
           lf.collected,
           lf.charged - lf.received as month_balance,
           lf.earlier_balance,
           lf.charged - lf.received + lf.earlier_balance as total_owed,
           lf.has_month_charge,
           lf.days_late
      from owned_units ou
      join month_leases ml on ml.unit_id = ou.unit_id
      join lease_figures lf on lf.lease_id = ml.lease_id
    union all
    select ou.property_id,
           ou.unit_id,
           ou.unit_number,
           ou.unit_sort,
           'vacant'::text,
           null::uuid,
           null::text,
           null::text,
           null::integer,
           null::boolean,
           null::date,
           null::numeric,
           null::numeric,
           null::numeric,
           null::numeric,
           null::numeric,
           null::numeric,
           null::boolean,
           null::integer
      from owned_units ou
     where not exists (select 1 from month_leases ml where ml.unit_id = ou.unit_id)
  ),
  property_rolls as (
    select p.id as property_id,
           p.name as property_name,
           p.address_line1,
           count(distinct r.unit_id)::int as unit_count,
           count(*) filter (where r.kind = 'lease' and r.tracked)::int as tracked_leases,
           count(*) filter (where r.kind = 'lease' and not r.tracked)::int as untracked_leases,
           sum(r.charged) filter (where r.tracked) as charged,
           sum(r.received) filter (where r.tracked) as received,
           sum(r.month_balance) filter (where r.tracked) as month_balance,
           sum(r.earlier_balance) filter (where r.tracked) as earlier_balance,
           sum(r.total_owed) filter (where r.tracked) as total_owed,
           jsonb_agg(
             jsonb_build_object(
               'kind', r.kind,
               'unit_id', r.unit_id,
               'unit_number', r.unit_number,
               'lease_id', r.lease_id,
               'lease_status', r.lease_status,
               'tenant_name', r.tenant_name,
               'rent_amount', r.rent_amount,
               'tracked', r.tracked,
               'charged', case when r.tracked then round(r.charged, 2) end,
               'received', case when r.tracked then round(r.received, 2) end,
               'month_balance', case when r.tracked then round(r.month_balance, 2) end,
               'earlier_balance', case when r.tracked then round(r.earlier_balance, 2) end,
               'total_owed', case when r.tracked then round(r.total_owed, 2) end,
               'has_month_charge', case when r.tracked then r.has_month_charge end,
               'days_late', case when r.tracked then r.days_late end
             )
             order by r.unit_sort nulls last, lower(btrim(r.unit_number)), r.unit_id, r.start_date, r.lease_id
           ) as row_list
      from public.properties p
      join roll_rows r on r.property_id = p.id
     where p.owner_user_id = v_owner
     group by p.id, p.name, p.address_line1
  ),
  totals as (
    select sum(r.charged) filter (where r.tracked) as charged,
           sum(r.received) filter (where r.tracked) as received,
           sum(r.collected) filter (where r.tracked) as collected,
           sum(r.month_balance) filter (where r.tracked) as month_balance,
           sum(r.earlier_balance) filter (where r.tracked) as earlier_balance,
           sum(r.total_owed) filter (where r.tracked) as total_owed,
           count(*) filter (where r.tracked and r.days_late is not null)::int as late_leases,
           count(*) filter (where r.kind = 'lease' and r.tracked)::int as tracked_leases,
           count(*) filter (where r.kind = 'lease' and not r.tracked)::int as untracked_leases,
           count(*) filter (where r.kind = 'vacant')::int as vacant_units,
           count(distinct r.unit_id)::int as units,
           count(distinct r.property_id)::int as properties
      from roll_rows r
  )
  select jsonb_build_object(
           'month', v_month,
           'today', v_today,
           'earliest_month', (
             select date_trunc('month', min(l.ledger_start_date))::date
               from public.leases l
              where l.owner_user_id = v_owner
                and l.lease_status <> 'inactive'
                and l.ledger_start_date is not null
           ),
           'totals', jsonb_build_object(
             'charged', round(tt.charged, 2),
             'received', round(tt.received, 2),
             'collected', round(tt.collected, 2),
             'month_balance', round(tt.month_balance, 2),
             'earlier_balance', round(tt.earlier_balance, 2),
             'total_owed', round(tt.total_owed, 2),
             'late_leases', tt.late_leases,
             'tracked_leases', tt.tracked_leases,
             'untracked_leases', tt.untracked_leases,
             'vacant_units', tt.vacant_units,
             'units', tt.units,
             'properties', tt.properties
           ),
           'properties', coalesce((
             select jsonb_agg(
                      jsonb_build_object(
                        'property_id', pr.property_id,
                        'property_name', pr.property_name,
                        'address_line1', pr.address_line1,
                        'unit_count', pr.unit_count,
                        'subtotal', jsonb_build_object(
                          'charged', round(pr.charged, 2),
                          'received', round(pr.received, 2),
                          'month_balance', round(pr.month_balance, 2),
                          'earlier_balance', round(pr.earlier_balance, 2),
                          'total_owed', round(pr.total_owed, 2),
                          'tracked_leases', pr.tracked_leases,
                          'untracked_leases', pr.untracked_leases
                        ),
                        'rows', pr.row_list
                      )
                      order by lower(pr.property_name), pr.property_id
                    )
               from property_rolls pr
           ), '[]'::jsonb)
         )
    into v_result
    from totals tt;

  return v_result;
end;
$function$;

revoke all on function public.get_rent_roll(date, date) from public, anon, authenticated;
grant execute on function public.get_rent_roll(date, date) to authenticated;

comment on function public.get_rent_roll(date, date) is
  'Owner-scoped monthly rent roll (ROLL-01, ROLL-04): one jsonb value with a row per lease overlapping p_month (not draft, pending_signature or inactive) on every non-inactive unit of every non-inactive property, a Vacant row per unit with none, per-property subtotals and totals. Figures come only from the ledger (D-02): Charged and Received (receipts matched by charge_id) over the month''s non-voided, non-opening lines; Earlier balance = unpaid remainder of earlier lines, opening lines included; Total owed = both balances. The lease rent_amount is a per-row reference, never summed. An untracked lease (ledger_start_date null or after the month end) returns null figures, never 0, and is excluded from subtotals and totals, which count it (D-04). Days late = owner day minus the late date of the oldest unpaid late line due by the month end, through rent_charge_is_late with the raw due_date, so a line with no due date is never late, as in get_lease_ledger_summary (D-03, D-05, D-28). Totals also carry Collected, the figure get_collection_rate reads: paid against each of the month''s lines, capped at the line''s amount, a credit adding nothing (P0-2). p_today bounded by owner_local_day (66.3.1 DATE-01). SECURITY DEFINER, every read filtered by auth.uid(); no caller raises 42501. authenticated-executable.';

drop function if exists public.get_collection_rate(uuid, date, date);

create function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)
returns TABLE(scheduled numeric, collected numeric, rate numeric, tracked_leases integer, untracked_leases integer)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_pct constant numeric := 100;
  v_totals jsonb;
  v_due numeric;
  v_paid numeric;
begin
  if p_user_id is distinct from (select auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  p_month := coalesce(p_month, date_trunc('month', v_today)::date);
  v_totals := public.get_rent_roll(p_month, p_today) -> 'totals';
  v_due := greatest(coalesce((v_totals ->> 'charged')::numeric, 0), 0);
  v_paid := least(coalesce((v_totals ->> 'collected')::numeric, 0), v_due);
  return query
  select v_due,
         v_paid,
         case when v_due > 0 then round(v_paid / v_due * v_pct, 1) else 0 end,
         (v_totals ->> 'tracked_leases')::integer,
         (v_totals ->> 'untracked_leases')::integer;
end;
$function$;

revoke all on function public.get_collection_rate(uuid, date, date) from public, anon, authenticated, service_role;
grant execute on function public.get_collection_rate(uuid, date, date) to authenticated;

comment on function public.get_collection_rate(uuid, date, date) is
  'Owner-scoped collection-rate KPI source (LEDGER-08, D-08; fix list P0-2, 2026-12-20), one definition with the Rent Roll: it reads public.get_rent_roll(p_month, p_today) -> totals and reads no table itself. scheduled = the roll''s Charged for the month (the non-voided, non-opening lines due in it on tracked leases, credits subtracting), floored at 0; collected = the roll''s Collected (paid against each of those lines, capped at the line''s amount, a credit adding nothing), capped at scheduled; rate = round(collected / scheduled * 100, 1), from 0 to 100, honest 0 when scheduled = 0; tracked_leases and untracked_leases = the roll''s lease counts for the month. p_month defaults to the first of the owner month, from p_today bounded by owner_local_day (66.3.1 DATE-01). Guards p_user_id = auth.uid(), null-safe (42501). authenticated-executable.';
