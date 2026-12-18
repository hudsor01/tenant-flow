-- Phase 66.5 follow-up: four review findings on the late-rent alerts and the
-- rent roll (PR #1171; D-05, D-11, D-12, D-28, UI-SPEC S9).
--
-- 20261215015320_rent_late_alerts.sql and 20261215015226_rent_roll.sql are
-- live, and their bodies equal production's (md5(prosrc) compared
-- 2026-12-15), so each function below starts from that file's text. The
-- signatures, SECURITY DEFINER, search_path, revokes and grants are unchanged
-- and restated; each comment is restated, changed only where it describes
-- what changes here.
--
-- 1. queue_rent_late_alerts applied its batch cap (order by c.id limit 10000)
--    before ON CONFLICT (charge_id) DO NOTHING dropped the charges already
--    alerted. An alerted charge stays a candidate for 3 days, so alerted
--    charges with lower ids could fill the batch and a newly late charge
--    could leave its window with no alert. The select now leaves out a charge
--    that has an alert row (NOT EXISTS); ON CONFLICT stays for two runs that
--    race (D-11, D-12).
-- 2. The same function's in-app text said a charge "is unpaid" and showed its
--    full amount, a part-paid charge included. It now reads 'Rent of $X due
--    <date> for <tenant> at <place> has not been paid in full.' (UI-SPEC S9),
--    with ' for <tenant>' only when the lease has a tenant name, as before. It
--    shares the send-rent-late-alerts email's amount, tenant, place and "has
--    not been paid in full" ending; the email's sentence is longer (its grace
--    clause, the month spelled out), so the two are not the same text.
-- 3. The comment on rent_late_alerts.late_on called it the day the charge
--    became late. It is due_date plus the clamped grace, the LAST day the
--    charge is not late: rent_charge_is_late tests due + grace < the day, so
--    the charge is late from late_on + 1. The comment now says so.
-- 4. get_rent_roll passed coalesce(c.due_date, c.period_start,
--    c.created_at::date) to rent_charge_is_late and into the late date, so a
--    line with no due date was late from its period start (or its creation
--    day). get_lease_ledger_summary passes the raw c.due_date, and isLate in
--    src/lib/ledger/ledger-math.ts never calls a line without a due date late,
--    so the roll and the ledger tab disagreed (D-05). The late test and the
--    late date now read the raw due_date. The coalesced date still places the
--    line: in the month's Charged or in the earlier balance, and in the D-28
--    bound, which is placement too (it keeps the lines the month's Total owed
--    counts, by the same date). A line with a due date is unchanged, its
--    coalesced date being its due date, so days late is the same for it.
--
-- Rollback: rollbacks/20261216041057_rent_late_followups.rollback.sql.

create or replace function public.queue_rent_late_alerts(p_lease_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
  v_count integer := 0;
  v_amount numeric;
  v_due date;
  v_tenant text;
  v_property text;
  v_unit_number text;
begin
  -- UTC day on purpose (66.3.1 DATE-03, D-24, D-30): the cron job
  -- queue-rent-late-alerts runs at 06:20 UTC = 00:20 CST / 01:20 CDT, when the
  -- UTC date is the Central date. At 05:30 UTC it would still be the previous
  -- Central day and alert a day early (RESEARCH Pitfall 1).
  --
  -- The primary key is the once-only guarantee. A charge already alerted is
  -- left out before the batch cap (NOT EXISTS): it stays a candidate for 3
  -- days, and the cap is applied before ON CONFLICT, so alerted charges with
  -- lower ids would otherwise fill the 10000 rows and a newly late charge
  -- could leave its window unalerted. ON CONFLICT still skips a charge a
  -- concurrent run inserted first. Only rows this run inserted are notified.
  -- No row lock on rent_charges: FOR UPDATE would conflict with the FK key
  -- share every receipt or reversal insert takes on its charge.
  for r in
    insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on)
    select c.id,
           c.lease_id,
           c.owner_user_id,
           c.due_date + greatest(coalesce(l.grace_period_days, 0), 0)
      from public.rent_charges c
      join public.leases l
        on l.id = c.lease_id
       and l.owner_user_id = c.owner_user_id
     where c.type = 'rent'
       and c.reverses_id is null
       and not exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = c.owner_user_id)
       and (p_lease_id is null or c.lease_id = p_lease_id)
       and l.lease_status not in ('draft', 'pending_signature', 'inactive')
       and public.rent_charge_is_late(c.type, false, c.due_date, l.grace_period_days, c.amount, (select sum(rr.amount) from public.rent_receipts rr where rr.charge_id = c.id and rr.owner_user_id = c.owner_user_id), current_date)
       and c.due_date + greatest(coalesce(l.grace_period_days, 0), 0) between current_date - 3 and current_date - 1
       and not exists (select 1 from public.rent_late_alerts a where a.charge_id = c.id)
     order by c.id
     limit 10000
    on conflict (charge_id) do nothing
    returning charge_id, lease_id, owner_user_id
  loop
    select c.amount,
           c.due_date,
           coalesce(
             nullif(btrim(t.name), ''),
             nullif(btrim(concat_ws(' ', t.first_name, t.last_name)), '')
           ),
           p.name,
           u.unit_number
      into v_amount, v_due, v_tenant, v_property, v_unit_number
      from public.rent_charges c
      join public.leases l
        on l.id = c.lease_id
       and l.owner_user_id = r.owner_user_id
      left join public.units u
        on u.id = l.unit_id
       and u.owner_user_id = r.owner_user_id
      left join public.properties p
        on p.id = u.property_id
       and p.owner_user_id = r.owner_user_id
      left join public.tenants t
        on t.id = l.primary_tenant_id
       and t.owner_user_id = r.owner_user_id
     where c.id = r.charge_id
       and c.owner_user_id = r.owner_user_id;

    perform public.create_notification(
      r.owner_user_id,
      'rent_late',
      'Rent is late',
      'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY')
        || coalesce(' for ' || v_tenant, '')
        || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || ' has not been paid in full.',
      'lease',
      r.lease_id,
      '/leases/' || r.lease_id || '?tab=ledger'
    );

    update public.rent_late_alerts a
       set notified_at = now()
     where a.charge_id = r.charge_id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

comment on function public.queue_rent_late_alerts(uuid) is
  'Late-rent alert queue (ROLL-02, D-12, D-24, D-25). Inserts one rent_late_alerts row per non-voided rent charge whose late date (due_date + grace, clamped) is 1 to 3 days before the UTC day and that public.rent_charge_is_late calls late, on leases that are not draft, pending_signature or inactive, skipping a charge that already has an alert row before the 10000-row batch cap; ON CONFLICT (charge_id) DO NOTHING covers a concurrent run. For each row it inserted it calls create_notification(rent_late, action /leases/<id>?tab=ledger) and stamps notified_at, in the same transaction. No plan filter. p_lease_id limits the run to one lease (integration tests never run the global form). Meant for cron queue-rent-late-alerts at 06:20 UTC, scheduled separately (D-32). service_role only.';

revoke all on function public.queue_rent_late_alerts(uuid) from public, anon, authenticated;
grant execute on function public.queue_rent_late_alerts(uuid) to service_role;

comment on column public.rent_late_alerts.late_on is
  'The last day the charge is not late: due_date plus the lease grace period (null or negative = 0). rent_charge_is_late calls a charge late once due_date + grace is before the day, so the charge is late from the day after late_on.';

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
