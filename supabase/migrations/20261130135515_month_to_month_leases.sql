-- QA 2026-11-29 F36/Q2 (owner decision): a month-to-month lease has no end
-- date.
--
-- The lease wizard's "Month-to-month" preset set end_date to the start date
-- plus one month, because end_date was required; the nightly expire_leases()
-- then expired the lease after its first month. A month-to-month lease now
-- stores end_date as null and runs until the owner terminates it.
--
-- Every reader of leases.end_date in the database already treats null as
-- open-ended, so they need no change:
--   - expire_leases(), queue_lease_reminders(), get_lease_stats(),
--     get_dashboard_stats() and get_dashboard_data_v2() compare end_date with
--     a date, which null never satisfies: a month-to-month lease never
--     expires, is never reminded of an end, and is never "expiring soon";
--   - dashboard_lease_position(), generate_lease_rent_charges(),
--     get_collection_rate(), get_dashboard_time_series(),
--     get_financial_overview(), get_occupancy_trends_optimized() and
--     get_revenue_trends_optimized() test `end_date is null or ...`, so the
--     lease counts as running;
--   - leases_unit_date_overlap_exclusion uses coalesce(end_date,
--     '9999-12-31'), so a month-to-month lease holds its unit from its start;
--   - reject_signed_lease_term_edits() compares with `is distinct from`.
--
-- bulk_import_create_lease() is the exception: it required an end date, and
-- its overlap pre-check (`l.end_date >= p_start_date`) missed an existing
-- open-ended lease (the exclusion constraint still caught it, with a raw
-- constraint error). It now takes a blank end date as month-to-month and
-- treats null as open-ended on both sides of the check. Its ACL is unchanged
-- (CREATE OR REPLACE keeps it: postgres and authenticated).

alter table public.leases alter column end_date drop not null;

comment on column public.leases.end_date is
  'Last day of the lease; null for a month-to-month lease, which runs until terminated.';

create or replace function public.bulk_import_create_lease(p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_lease_id uuid;
begin
  if v_owner_id is null then
    raise exception 'Not authenticated';
  end if;

  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  if p_unit_id is null then
    raise exception 'Unit ID is required';
  end if;

  if p_primary_tenant_id is null then
    raise exception 'Tenant ID is required';
  end if;

  if p_start_date is null then
    raise exception 'Start date is required';
  end if;

  -- QA 2026-11-29 F36: a blank end date is a month-to-month lease.

  if p_payment_day is null then
    raise exception 'Payment day is required';
  end if;

  if p_payment_day < 1 or p_payment_day > 31 then
    raise exception 'Payment day must be between 1 and 31';
  end if;

  if p_rent_amount is null or p_rent_amount <= 0 then
    raise exception 'Rent amount must be greater than 0';
  end if;

  if p_security_deposit is null or p_security_deposit < 0 then
    raise exception 'Security deposit cannot be negative';
  end if;

  if p_end_date < p_start_date then
    raise exception 'End date must be on or after start date';
  end if;

  if char_length(p_rent_currency) <> 3 then
    raise exception 'Rent currency must be a 3-letter ISO code';
  end if;

  if p_lease_status not in ('draft', 'pending_signature', 'active') then
    raise exception 'Lease status must be draft, pending_signature, or active';
  end if;

  if not exists (
    select 1 from public.units u
    join public.properties p on p.id = u.property_id
    where u.id = p_unit_id
      and p.owner_user_id = v_owner_id
  ) then
    raise exception 'Unit % is not yours or does not exist', p_unit_id;
  end if;

  if not exists (
    select 1 from public.tenants
    where id = p_primary_tenant_id
      and owner_user_id = v_owner_id
  ) then
    raise exception 'Tenant % is not yours or does not exist', p_primary_tenant_id;
  end if;

  -- A null end date on either lease is open-ended, as in
  -- leases_unit_date_overlap_exclusion.
  if exists (
    select 1 from public.leases l
    where l.unit_id = p_unit_id
      and l.lease_status in ('draft', 'pending_signature', 'active')
      and l.start_date <= coalesce(p_end_date, 'infinity'::date)
      and coalesce(l.end_date, 'infinity'::date) >= p_start_date
  ) then
    raise exception 'Unit % already has an active or pending lease overlapping % to %',
      p_unit_id, p_start_date, coalesce(p_end_date::text, 'month-to-month');
  end if;

  insert into public.leases (
    unit_id, primary_tenant_id, start_date, end_date, rent_amount,
    rent_currency, security_deposit, payment_day, lease_status, owner_user_id
  ) values (
    p_unit_id, p_primary_tenant_id, p_start_date, p_end_date, p_rent_amount,
    upper(p_rent_currency), p_security_deposit, p_payment_day, p_lease_status, v_owner_id
  )
  returning id into v_lease_id;

  insert into public.lease_tenants (lease_id, tenant_id, is_primary, responsibility_percentage)
  values (v_lease_id, p_primary_tenant_id, true, 100)
  on conflict (lease_id, tenant_id) do nothing;

  return v_lease_id;
end;
$function$;
