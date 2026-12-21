-- Rollback of 20261221180000_lease_import_status_and_grace.sql: the database
-- as 20261130135515_month_to_month_leases.sql left bulk_import_create_lease().
--
-- Roll the app back first: the bundle that ships with the migration sends
-- p_grace_period_days, which the nine-argument function below does not take
-- (PostgREST answers PGRST202 and every imported row fails). Leases already
-- imported keep their status and grace period.
--
-- The ten-argument function is dropped and the nine-argument one re-created
-- with the body of 20261130135515, verbatim: md5(prosrc)
-- 347053857d6b4abf5f41a72f96b61f08. The drop takes the ACL and the comment
-- with it, so both are restated: postgres and authenticated may execute.

drop function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer);

create function public.bulk_import_create_lease(p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text)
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

revoke all on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text)
  to authenticated;

comment on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text) is
  'Atomic lease + lease_tenants insert for landlord-only bulk CSV import. Validates inputs, enforces unit + tenant ownership, rejects date-range overlaps with existing active leases on the same unit, and inserts both rows in one transaction. Does not call assert_can_create_lease (which targets the legacy tenant-invitation flow incompatible with landlord-only tenants).';
