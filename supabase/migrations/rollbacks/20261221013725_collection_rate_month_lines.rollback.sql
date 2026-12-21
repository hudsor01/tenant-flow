-- Rollback of 20261221013725_collection_rate_month_lines.sql: production
-- as it was before it (read 2026-12-20).
--
-- Deploy the frontend that predates the migration FIRST: its successor's
-- mapper requires get_collection_rate's tracked_leases and untracked_leases
-- and refuses a rate above 100, so this rollback under it turns the
-- Dashboard tile "Unavailable" and empties the /reports strip.
--
-- get_collection_rate: dropped (its return columns change back, which
-- CREATE OR REPLACE cannot do) and created with production's body, the text
-- of 20261213164542_collection_rate_tracking_month.sql (md5(prosrc)
-- 780c1c70661f7cc2a7e90aac908d9ca8), its three columns and its comment,
-- verbatim. DROP + CREATE grants EXECUTE to PUBLIC, so it is revoked from
-- public, anon, authenticated and service_role and granted to authenticated:
-- production's ACL, {postgres=X/postgres,authenticated=X/postgres}.
--
-- get_rent_roll: production's body, revoke, grant and comment, the text of
-- 20261216041057_rent_late_followups.sql byte for byte (md5(prosrc)
-- 12ce726693e619ea4fb2ca0b0a495a58). The signature is unchanged, so CREATE
-- OR REPLACE keeps its ACL.
--
-- Pure ASCII.

drop function if exists public.get_collection_rate(uuid, date, date);

create function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)
returns TABLE(scheduled numeric, collected numeric, rate numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_pct constant numeric := 100;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  p_month := coalesce(p_month, date_trunc('month', v_today)::date);

  return query
  with sched as (
    select coalesce(sum(l.rent_amount), 0)::numeric(10,2) as s
    from public.leases l
    where l.owner_user_id = p_user_id
      and l.lease_status in ('active', 'ended', 'expired', 'terminated')
      and l.start_date <= (p_month + interval '1 month' - interval '1 day')::date
      and (l.end_date is null or l.end_date >= p_month)
      and l.ledger_start_date is not null
      and l.ledger_start_date <= (p_month + interval '1 month' - interval '1 day')::date
  ),
  coll as (
    select coalesce(sum(rr.amount), 0)::numeric(10,2) as c
    from public.rent_receipts rr
    where rr.owner_user_id = p_user_id
      and rr.received_date >= p_month
      and rr.received_date < (p_month + interval '1 month')::date
  )
  select
    sched.s,
    coll.c,
    case when sched.s > 0 then round(coll.c / sched.s * v_pct, 1) else 0 end
  from sched, coll;
end;
$function$;

revoke all on function public.get_collection_rate(uuid, date, date) from public, anon, authenticated, service_role;
grant execute on function public.get_collection_rate(uuid, date, date) to authenticated;

comment on function public.get_collection_rate(uuid, date, date) is
  'Owner-scoped collection-rate KPI source (LEDGER-08, D-08; 2026-12-12 audit, 2026-12-13 QA): scheduled (Sum rent_amount of leases active in p_month that track rent and started tracking by the month''s last day, ledger_start_date <= end of p_month: the month tracking starts counts, its rent due through the opening balance or the month''s charge, and earlier months and leases without ledger_start_date count nothing), collected (Sum of receipts received in p_month against any charge, whatever its type or period, so it can exceed scheduled), rate = round(collected / scheduled * 100, 1), which can exceed 100, honest 0 when scheduled = 0. Single integer->numeric cast on rent_amount; no cents. p_month defaults to the first of the owner month, from p_today bounded by owner_local_day (66.3.1 DATE-01). Guards p_user_id = auth.uid() (42501). authenticated-executable.';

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
  'Owner-scoped monthly rent roll (ROLL-01, ROLL-04): one jsonb value with a row per lease overlapping p_month (not draft, pending_signature or inactive) on every non-inactive unit of every non-inactive property, a Vacant row per unit with none, per-property subtotals and totals. Figures come only from the ledger (D-02): Charged and Received (receipts matched by charge_id) over the month''s non-voided, non-opening lines; Earlier balance = unpaid remainder of earlier lines, opening lines included; Total owed = both balances. The lease rent_amount is a per-row reference, never summed. An untracked lease (ledger_start_date null or after the month end) returns null figures, never 0, and is excluded from subtotals and totals, which count it (D-04). Days late = owner day minus the late date of the oldest unpaid late line due by the month end, through rent_charge_is_late with the raw due_date, so a line with no due date is never late, as in get_lease_ledger_summary (D-03, D-05, D-28). p_today bounded by owner_local_day (66.3.1 DATE-01). SECURITY DEFINER, every read filtered by auth.uid(); no caller raises 42501. authenticated-executable.';
