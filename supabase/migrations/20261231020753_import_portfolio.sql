-- Phase 75 (IMPORT-05, IMPORT-07): a whole portfolio from one spreadsheet, and
-- each imported lease in its own property's state.
--
-- import_portfolio saves everything the owner saw in the preview, or nothing:
-- it is one statement, so a row that fails takes the rest back with it. It runs
-- as the caller. Row-level security, the plan limits and the lease rules all
-- apply to it as they do to a form.
--
-- leases.governing_state defaults to 'TX'. bulk_import_create_lease (the lease
-- CSV import and the setup wizard) never set it, so a lease anywhere else was
-- recorded under Texas law. Existing leases are left as they are.

-- The state a lease on a property is under; null when the property's state is
-- not one leases_governing_state_check takes.
create function public.lease_state(p_state text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when upper(btrim(p_state)) = any (array[
    'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA',
    'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
    'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT',
    'VA','WA','WV','WI','WY','DC','AS','GU','MP','PR','VI'
  ]) then upper(btrim(p_state)) end;
$$;

revoke all on function public.lease_state(text) from public, anon, authenticated;
grant execute on function public.lease_state(text) to authenticated;

-- The live function (it runs as the caller, since narrow_function_rights), with
-- governing_state added to the insert.
create or replace function public.bulk_import_create_lease(p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text, p_grace_period_days integer DEFAULT NULL::integer)
 returns uuid
 language plpgsql
 set search_path to 'public', 'pg_temp'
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
    grace_period_days, governing_state
  ) values (
    p_unit_id, p_primary_tenant_id, p_start_date, p_end_date, p_rent_amount,
    upper(p_rent_currency), p_security_deposit, p_payment_day, p_lease_status, v_owner_id,
    coalesce(p_grace_period_days, 0),
    (select public.lease_state(p.state)
       from public.units u join public.properties p on p.id = u.property_id
      where u.id = p_unit_id)
  )
  returning id into v_lease_id;

  insert into public.lease_tenants (lease_id, tenant_id, is_primary, responsibility_percentage)
  values (v_lease_id, p_primary_tenant_id, true, 100)
  on conflict (lease_id, tenant_id) do nothing;

  return v_lease_id;
end;
$function$;

-- p_properties, p_units, p_tenants and p_leases are lists. A unit names its
-- property by its place in p_properties (from 0), and a lease its unit and
-- tenant the same way. An entry with an id is a record the account has.
create function public.import_portfolio(
  p_properties jsonb,
  p_units jsonb,
  p_tenants jsonb,
  p_leases jsonb,
  p_tracking_start date default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid := (select auth.uid());
  v_properties uuid[] := '{}';
  v_units uuid[] := '{}';
  v_tenants uuid[] := '{}';
  v_item jsonb;
  v_id uuid;
  v_unit uuid;
  v_start date;
  v_end date;
  v_added jsonb := '{"properties": 0, "units": 0, "tenants": 0, "leases": 0}';
begin
  if v_owner is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  perform public.assert_owner_can_write();

  if greatest(
    jsonb_array_length(p_properties), jsonb_array_length(p_units),
    jsonb_array_length(p_tenants), jsonb_array_length(p_leases)
  ) > 250 then
    raise exception 'Import up to 250 units at a time.' using errcode = '22023';
  end if;

  -- One import per owner at a time: a second click waits, then meets the
  -- first one's records below.
  perform pg_advisory_xact_lock(hashtextextended('import_portfolio:' || v_owner, 0));

  for v_item in select value from jsonb_array_elements(p_properties) with ordinality order by ordinality loop
    v_id := (v_item ->> 'id')::uuid;
    if v_id is null then
      if exists (
        select 1 from public.properties p
         where p.owner_user_id = v_owner
           and p.status <> 'inactive'
           and lower(btrim(p.address_line1)) = lower(btrim(v_item ->> 'address_line1'))
           and btrim(p.postal_code) = btrim(v_item ->> 'postal_code')
      ) then
        raise exception '% is already in your account. Choose the file again to add only what is new.',
          v_item ->> 'address_line1' using errcode = '22023';
      end if;
      insert into public.properties (
        owner_user_id, name, address_line1, city, state, postal_code, property_type
      ) values (
        v_owner, v_item ->> 'name', v_item ->> 'address_line1', v_item ->> 'city',
        v_item ->> 'state', v_item ->> 'postal_code', v_item ->> 'property_type'
      ) returning id into v_id;
      v_added := jsonb_set(v_added, '{properties}', to_jsonb((v_added ->> 'properties')::int + 1));
    end if;
    v_properties := v_properties || v_id;
  end loop;

  for v_item in select value from jsonb_array_elements(p_units) with ordinality order by ordinality loop
    v_id := (v_item ->> 'id')::uuid;
    if v_id is null then
      if (v_item ->> 'rent_amount')::int < 0 then
        raise exception 'Rent cannot be negative' using errcode = '22023';
      end if;
      insert into public.units (
        owner_user_id, property_id, unit_number, bedrooms, bathrooms, square_feet, rent_amount
      ) values (
        v_owner, v_properties[(v_item ->> 'property')::int + 1], v_item ->> 'unit_number',
        (v_item ->> 'bedrooms')::int, (v_item ->> 'bathrooms')::numeric,
        (v_item ->> 'square_feet')::int, (v_item ->> 'rent_amount')::int
      ) returning id into v_id;
      v_added := jsonb_set(v_added, '{units}', to_jsonb((v_added ->> 'units')::int + 1));
    end if;
    v_units := v_units || v_id;
  end loop;

  for v_item in select value from jsonb_array_elements(p_tenants) with ordinality order by ordinality loop
    v_id := (v_item ->> 'id')::uuid;
    if v_id is null then
      insert into public.tenants (owner_user_id, first_name, last_name, name, email, phone)
      values (
        v_owner, v_item ->> 'first_name', v_item ->> 'last_name',
        concat_ws(' ', v_item ->> 'first_name', v_item ->> 'last_name'),
        v_item ->> 'email', v_item ->> 'phone'
      ) returning id into v_id;
      v_added := jsonb_set(v_added, '{tenants}', to_jsonb((v_added ->> 'tenants')::int + 1));
    end if;
    v_tenants := v_tenants || v_id;
  end loop;

  -- bulk_import_create_lease checks who owns the unit and the tenant, the
  -- terms, and that no other lease covers the same dates.
  for v_item in select value from jsonb_array_elements(p_leases) with ordinality order by ordinality loop
    v_unit := v_units[(v_item ->> 'unit')::int + 1];
    v_start := (v_item ->> 'start_date')::date;
    v_end := (v_item ->> 'end_date')::date;
    v_id := public.bulk_import_create_lease(
      p_unit_id => v_unit,
      p_primary_tenant_id => v_tenants[(v_item ->> 'tenant')::int + 1],
      p_start_date => v_start,
      p_end_date => v_end,
      p_rent_amount => (v_item ->> 'rent_amount')::int,
      p_security_deposit => (v_item ->> 'security_deposit')::int,
      p_payment_day => (v_item ->> 'payment_day')::int,
      p_lease_status => 'active',
      p_grace_period_days => 3
    );
    if p_tracking_start is not null then
      perform public.start_lease_ledger(
        p_lease_id => v_id,
        p_start_date => greatest(p_tracking_start, v_start),
        p_opening_balance => 0
      );
    end if;
    v_added := jsonb_set(v_added, '{leases}', to_jsonb((v_added ->> 'leases')::int + 1));
  end loop;

  return v_added;
end;
$$;

comment on function public.import_portfolio(jsonb, jsonb, jsonb, jsonb, date) is
  'Adds the properties, units, tenants and active leases of one spreadsheet, all or none, as the calling owner. Returns how many of each were added.';

revoke all on function public.import_portfolio(jsonb, jsonb, jsonb, jsonb, date) from public, anon, authenticated;
grant execute on function public.import_portfolio(jsonb, jsonb, jsonb, jsonb, date) to authenticated;
