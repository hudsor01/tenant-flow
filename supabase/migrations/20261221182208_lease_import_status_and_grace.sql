-- P1-9 (owner's pre-campaign fix list, 2026-12-21): the CSV lease import
-- gains a grace period, and takes only the statuses an import can mean.
--
-- An imported lease had no path for its grace period: this function took no
-- such argument and its insert left the column to its default, 0, which the
-- lease page shows as "None" (the lease wizard starts at 3 days). The import
-- also could not say a lease is already running.
--
-- bulk_import_create_lease() changes in three places, and nowhere else:
--   1. a trailing argument, p_grace_period_days integer default null. Outside
--      0..30 it is refused with a readable message, ahead of the raw 23514
--      of leases_grace_period_days_check; the insert writes
--      coalesce(p_grace_period_days, 0), so a caller that leaves it out (the
--      app bundle from before this change, which sends eight arguments)
--      stores 0 as before;
--   2. p_lease_status accepts draft and active only. pending_signature is
--      refused: it locks the lease's terms (reject_signed_lease_term_edits)
--      with no signing request behind it. A null status, which reached the
--      insert's NOT NULL as a raw error, gets the same message;
--   3. the insert names grace_period_days.
--
-- The function is DROPPED and re-created, not replaced: CREATE OR REPLACE
-- with one more argument would leave the nine-argument function beside the
-- new one, and PostgREST cannot choose between two overloads that both
-- match a call. The drop takes the ACL and the comment with it, so both are
-- restated below.
--
-- Production body: the newest definition in this repository
-- (20261130135515_month_to_month_leases.sql) has md5(prosrc)
-- 347053857d6b4abf5f41a72f96b61f08, which is production's md5(prosrc) as
-- read on 2026-12-21, so the body below starts from that text.
--   md5(prosrc) before: 347053857d6b4abf5f41a72f96b61f08
--   md5(prosrc) after:  54e7434ab65f887534078208bc3a4f91
-- (the text between the dollar-quote markers, hashed as UTF-8).
--
-- Production ACL before (restated below): postgres and authenticated may
-- execute; public and anon may not. SECURITY DEFINER, search_path = public.
--
-- Apply the migration before deploying the app: the new bundle sends
-- p_grace_period_days, which the nine-argument function does not take.
--
-- Rollback: rollbacks/20261221182208_lease_import_status_and_grace.rollback.sql.

drop function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text);

create function public.bulk_import_create_lease(p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text, p_grace_period_days integer DEFAULT NULL::integer)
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

  -- P1-9 (2026-12-21): pending_signature is refused. It locks the lease's
  -- terms (reject_signed_lease_term_edits) with no signing request behind it.
  if p_lease_status is null or p_lease_status not in ('draft', 'active') then
    raise exception 'Lease status must be draft or active';
  end if;

  -- P1-9: the range leases_grace_period_days_check enforces, refused here
  -- with a message the import can show. Null (an argument left out) is 0.
  if p_grace_period_days < 0 or p_grace_period_days > 30 then
    raise exception 'Grace period must be between 0 and 30 days';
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
    rent_currency, security_deposit, payment_day, lease_status, owner_user_id,
    grace_period_days
  ) values (
    p_unit_id, p_primary_tenant_id, p_start_date, p_end_date, p_rent_amount,
    upper(p_rent_currency), p_security_deposit, p_payment_day, p_lease_status, v_owner_id,
    coalesce(p_grace_period_days, 0)
  )
  returning id into v_lease_id;

  insert into public.lease_tenants (lease_id, tenant_id, is_primary, responsibility_percentage)
  values (v_lease_id, p_primary_tenant_id, true, 100)
  on conflict (lease_id, tenant_id) do nothing;

  return v_lease_id;
end;
$function$;

revoke all on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer)
  to authenticated;

comment on function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer) is
  'Atomic lease + lease_tenants insert for the owner''s CSV lease import. Validates its inputs (status draft or active, grace period 0 to 30 days, null stored as 0), enforces unit and tenant ownership and an active plan, refuses a date-range overlap with a draft, pending or active lease on the unit, and inserts both rows in one transaction.';
