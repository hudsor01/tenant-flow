-- =============================================================================
-- A lapsed owner cannot add records through the API (QA 2026-11-28 B-01, D1)
-- =============================================================================
-- WHY. The subscription gate lived in one place: src/proxy.ts step 7 redirects
-- a non-admin whose subscription_status is not active, trialing or past_due
-- away from every private page. Nothing below the proxy repeated it. A lapsed
-- owner's session still holds a valid JWT, and PostgREST, the Storage API and
-- the owner RPCs accept it, so a direct API call (or a page left open while the
-- subscription ended) created properties, units, tenants, leases, maintenance
-- requests, expenses and application links with no plan at all. And the plan
-- limits read subscription_plan alone: customer-subscription-deleted.ts writes
-- subscription_status = 'canceled' and leaves subscription_plan as it was, so a
-- canceled Max owner kept unlimited properties, units and storage.
--
-- WHAT.
--   1. public.owner_can_write(): the caller is an admin, or their
--      subscription_status is one the proxy admits -- exactly
--      PROXY_ADMITTED_SUBSCRIPTION_STATUSES in src/lib/routes/private-routes.ts
--      ('active', 'trialing', 'past_due'; past_due is dunning grace). Change the
--      two together. public.assert_owner_can_write() raises the owner-facing
--      refusal (42501, hint 'subscription_inactive', the message
--      src/lib/mutation-error-handler.ts maps to the "Choose a plan" toast) and
--      otherwise returns true.
--   2. A RESTRICTIVE INSERT policy on every owner data table, so every
--      permissive INSERT policy is ANDed with it. It calls the raising
--      assert_owner_can_write(), so a refused insert reads as the plan message,
--      not as PostgREST's "new row violates row-level security policy".
--      Reads, updates and deletes are untouched: a lapsed owner still reads,
--      exports, corrects and deletes their data, and resubscribes from
--      Settings. Settings and system tables (users, user_preferences,
--      notification_settings, user_tour_progress, activity,
--      document_categories, blogs) are not gated.
--      An upsert (INSERT ... ON CONFLICT DO UPDATE) is checked against the
--      INSERT policy for the row it proposes, so it is refused even where it
--      would update an existing row (checked on a replayed stack). A plain
--      UPDATE stays open. The one owner-table upsert in the app, the document
--      template editor, is on a page the proxy already closes to this owner.
--   3. storage.objects: one restrictive INSERT policy over the four owner
--      buckets (tenant-documents, property-images, maintenance-photos,
--      inspection-photos). avatars and bulk-imports stay open. It uses the
--      boolean owner_can_write(): the Storage API strips a raised message to
--      its SQLSTATE, so raising there would add nothing.
--   4. The SECURITY DEFINER RPCs that insert owner records for an
--      authenticated caller run as postgres and bypass RLS, so each checks
--      first: bulk_import_create_lease (from
--      20260705003811_lease_tenants_primary_trigger.sql),
--      create_application_link (from
--      20260808225439_rental_application_rpc_fixes.sql) and start_lease_ledger
--      (from 20260725021100_rent_ledger_rpcs.sql). Bodies otherwise verbatim.
--      Not gated, on purpose: reverse_charge / reverse_receipt (a correction of
--      an existing ledger row, the ledger's only UPDATE/DELETE), the trigger
--      functions (create_primary_lease_tenant, handle_property_image_upload:
--      the insert that fires them is gated), the crons (generate_rent_charges,
--      queue_lease_reminders) and the service_role paths (meter_esign_send,
--      submit_rental_application: an applicant's submission, not the owner's).
--   5. get_user_plan_limits and get_owner_storage_limit_gb read the plan only
--      while the status is one the proxy admits; any other status falls to the
--      no-plan tier (1 property, 5 units, 1 GB), as pricing.ts's trial tier.
--      get_owner_storage_limit_gb also returns -1 (unlimited) for an admin, as
--      the property and unit limit triggers already exempt admins. Both start
--      from production's bodies (get_user_plan_limits as
--      20260510094421_phase_5_recognize_new_price_ids.sql wrote it,
--      get_owner_storage_limit_gb as 20261110123049 reconciled it);
--      CREATE OR REPLACE keeps their service_role-only ACLs.
--
-- ORDER. A BEFORE INSERT trigger runs before the policy check, so a lapsed
-- owner already past the no-plan tier's property or unit count is refused by
-- the plan-limit trigger ("plan limit reached", the same Upgrade toast) before
-- this policy is reached; one with room left is refused by the policy.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The predicate and the refusal
-- -----------------------------------------------------------------------------
create or replace function public.owner_can_write()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- Mirrors PROXY_ADMITTED_SUBSCRIPTION_STATUSES (src/lib/routes/private-routes.ts).
  select coalesce(
    (
      select u.is_admin
        or coalesce(u.subscription_status in ('active', 'trialing', 'past_due'), false)
      from public.users u
      where u.id = (select auth.uid())
    ),
    false
  );
$$;

comment on function public.owner_can_write() is
  'True when the caller (auth.uid()) is an admin or has a subscription_status the proxy admits (active, trialing, past_due; PROXY_ADMITTED_SUBSCRIPTION_STATUSES in src/lib/routes/private-routes.ts). False for no caller. QA 2026-11-28 B-01.';

revoke all on function public.owner_can_write() from public, anon, authenticated;
grant execute on function public.owner_can_write() to authenticated;

create or replace function public.assert_owner_can_write()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.owner_can_write() then
    raise exception 'Your plan is inactive. Choose a plan to add new records.'
      using errcode = '42501', hint = 'subscription_inactive';
  end if;
  return true;
end;
$$;

comment on function public.assert_owner_can_write() is
  'Returns true when owner_can_write(), else raises 42501 with hint subscription_inactive (the owner-facing plan message the app maps to its Choose a plan toast). Called by the restrictive INSERT policies on owner data tables and by the owner RPCs that insert as postgres. QA 2026-11-28 B-01.';

revoke all on function public.assert_owner_can_write() from public, anon, authenticated;
grant execute on function public.assert_owner_can_write() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Restrictive INSERT policies on the owner data tables
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'properties', 'units', 'tenants', 'leases', 'lease_tenants',
    'maintenance_requests', 'maintenance_request_photos', 'expenses',
    'documents', 'inspections', 'inspection_rooms', 'inspection_photos',
    'vendors', 'property_images', 'rent_charges', 'rent_receipts', 'reports',
    'document_template_definitions'
  ]
  loop
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated '
      'with check ((select public.assert_owner_can_write()))',
      v_table || '_insert_requires_active_plan', v_table);
  end loop;
end
$$;

-- -----------------------------------------------------------------------------
-- 3. storage.objects: the four owner buckets
-- -----------------------------------------------------------------------------
create policy objects_insert_requires_active_plan
  on storage.objects
  as restrictive
  for insert
  to authenticated
  with check (
    bucket_id not in ('tenant-documents', 'property-images', 'maintenance-photos', 'inspection-photos')
    or (select public.owner_can_write())
  );

-- -----------------------------------------------------------------------------
-- 4. The owner RPCs that insert as postgres
-- -----------------------------------------------------------------------------
-- bulk_import_create_lease: 20260705003811_lease_tenants_primary_trigger.sql + the check.
create or replace function public.bulk_import_create_lease(p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if p_end_date is null then
    raise exception 'End date is required';
  end if;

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

  if exists (
    select 1 from public.leases l
    where l.unit_id = p_unit_id
      and l.lease_status in ('draft', 'pending_signature', 'active')
      and l.start_date <= p_end_date
      and l.end_date >= p_start_date
  ) then
    raise exception 'Unit % already has an active or pending lease overlapping % to %',
      p_unit_id, p_start_date, p_end_date;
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

-- create_application_link: 20260808225439_rental_application_rpc_fixes.sql + the check.
create or replace function public.create_application_link(
  p_unit_id      uuid,
  p_expires_days integer default 60
)
  returns table (link_id uuid, raw_token text, expires_at timestamptz)
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_owner   uuid := (select auth.uid());
  v_days    integer;
  v_raw     text;
  v_id      uuid;
  v_expires timestamptz;
begin
  if v_owner is null then
    raise exception 'not authenticated';
  end if;

  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  -- One message for "this unit does not exist" and "this unit is not yours".
  -- Two distinct messages would let any signed-in owner probe unit ids and learn
  -- which ones belong to somebody else (T-66-02).
  if not exists (
    select 1
    from public.units un
    where un.id = p_unit_id
      and un.owner_user_id = v_owner
  ) then
    raise exception 'unit not found';
  end if;

  -- ---------------------------------------------------------------------------
  -- FIX F7: THE LOCK. Taken BEFORE the guard reads, and held to commit.
  --
  -- The guard below is a check-then-act. Without serialization two concurrent
  -- calls for the same unit both evaluate `if exists` against a snapshot in
  -- which the other's row is not yet visible, both pass, and both insert - and
  -- READ COMMITTED is the default here, so this is the ordinary case rather than
  -- an exotic one. A double-clicked Create button is enough.
  --
  -- The result is not cosmetic. Two active links for one unit means the panel,
  -- which renders only the newest, shows one of them; the owner revokes that one
  -- believing the listing is closed, and the hidden link keeps accepting
  -- applications against a unit that is no longer on the market.
  --
  -- An ADVISORY lock rather than a row lock, because there is no row to lock:
  -- the condition is about the ABSENCE of a link. `pg_advisory_xact_lock`
  -- releases at commit or rollback, needs no cleanup, and is keyed on the unit
  -- so two owners creating links for different units never queue behind one
  -- another. `hashtextextended` gives the bigint the single-argument form wants.
  --
  -- A PARTIAL UNIQUE INDEX CANNOT REPLACE THIS, and the original comment was
  -- right about the reason: the predicate needs now(), which is not immutable
  -- and therefore not indexable. What the original comment got wrong was the
  -- claim that the bare `if exists` "doubles as the double-click and race
  -- guard". It never did - for exactly the reason submit_rental_application
  -- takes `FOR UPDATE` on the link row before it evaluates its caps.
  -- ---------------------------------------------------------------------------
  perform pg_advisory_xact_lock(hashtextextended(p_unit_id::text, 0));

  -- Refuse while an ACTIVE link exists for this unit. Expired and revoked links
  -- do not block - UI-SPEC section C offers "Create a new link" in exactly those
  -- two states, and only "Revoke" while active.
  --
  -- This is what keeps "one active link per unit" true, and it is true only
  -- because of the advisory lock above.
  if exists (
    select 1
    from public.rental_application_links l
    where l.unit_id = p_unit_id
      and l.revoked_at is null
      and l.expires_at > now()
  ) then
    raise exception 'link already active';
  end if;

  -- Clamp rather than trust. An unbounded expiry turns a listing link into a
  -- permanent public write surface that nobody remembers exists, and a zero or
  -- negative value mints a link that is already dead - the owner would post it
  -- to a listing and never learn why no applications arrive.
  v_days := least(greatest(coalesce(p_expires_days, 60), 1), 365);

  -- 256 bits from the server's CSPRNG, hex-encoded. Never gen_random_uuid() as a
  -- token (122 bits of entropy and structured), never client-supplied entropy,
  -- and never a value that reached the server as a query parameter. See header
  -- note (b) for why this call is schema-qualified.
  v_raw     := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires := now() + make_interval(days => v_days);

  insert into public.rental_application_links (
    unit_id,
    owner_user_id,
    token_hash,
    raw_token,
    expires_at,
    created_by
  )
  values (
    p_unit_id,
    v_owner,
    encode(extensions.digest(v_raw, 'sha256'), 'hex'),
    v_raw,
    v_expires,
    v_owner
  )
  returning id into v_id;

  return query select v_id, v_raw, v_expires;
end;
$function$;

-- start_lease_ledger: 20260725021100_rent_ledger_rpcs.sql + the check.
create or replace function public.start_lease_ledger(
  p_lease_id       uuid,
  p_start_date     date,
  p_opening_balance numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid := (select auth.uid());
begin
  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  if not exists (
    select 1 from public.leases
    where id = p_lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  update public.leases
  set ledger_start_date = p_start_date
  where id = p_lease_id and owner_user_id = v_owner;

  -- Opening balance line (signed; positive = owed). type='opening' is exempt
  -- from the sign-discipline CHECK so a negative opening (credit) is allowed.
  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description
  )
  values (
    p_lease_id, v_owner, 'opening', p_opening_balance, p_start_date, p_start_date,
    'Opening balance'
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Plan limits follow the subscription status
-- -----------------------------------------------------------------------------
create or replace function public.get_user_plan_limits(p_user_id uuid)
returns table(properties_limit integer, units_limit integer, is_admin boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan         text;
  v_status       text;
  v_admin        boolean;
  v_props_limit  integer;
  v_units_limit  integer;
begin
  select u.subscription_plan, u.subscription_status, u.is_admin
    into v_plan, v_status, v_admin
  from public.users u
  where u.id = p_user_id;

  -- An ended subscription keeps its plan slug, so the slug is the plan only
  -- while the status is one the proxy admits (PROXY_ADMITTED_SUBSCRIPTION_STATUSES).
  if v_status is null or v_status not in ('active', 'trialing', 'past_due') then
    v_plan := null;
  end if;

  v_plan := lower(coalesce(v_plan, ''));

  case
    when v_plan = 'starter'
      or v_plan = 'price_1tvtaap3wcr53sdoymuzn7vf'
      or v_plan = 'price_1tvtaep3wcr53sdo7pbg6bcw' then
      v_props_limit := 5;
      v_units_limit := 25;
    when v_plan = 'growth'
      or v_plan = 'price_1tvtaip3wcr53sdoqnue1inv'
      or v_plan = 'price_1tvtamp3wcr53sdon4kufrvn' then
      v_props_limit := 20;
      v_units_limit := 100;
    when v_plan = 'max'
      or v_plan = 'tenantflow_max'
      or v_plan = 'price_1tvtaqp3wcr53sdo22vayfhp'
      or v_plan = 'price_1tvtaup3wcr53sdo5mnmsamf' then
      v_props_limit := -1;
      v_units_limit := -1;
    else
      v_props_limit := 1;
      v_units_limit := 5;
  end case;

  return query select v_props_limit, v_units_limit, coalesce(v_admin, false);
end;
$$;

create or replace function public.get_owner_storage_limit_gb(p_owner uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan   text;
  v_status text;
  v_admin  boolean;
begin
  select lower(coalesce(subscription_plan, '')), subscription_status, is_admin
    into v_plan, v_status, v_admin
  from public.users
  where id = p_owner;

  -- Admins are exempt, as from the property and unit limits.
  if coalesce(v_admin, false) then
    return -1;
  end if;

  -- An ended subscription keeps its plan slug: the no-plan tier applies.
  if v_status is null or v_status not in ('active', 'trialing', 'past_due') then
    return 1;
  end if;

  return case v_plan
    when 'starter'                        then 10
    when 'price_1tvtaap3wcr53sdoymuzn7vf' then 10
    when 'price_1tvtaep3wcr53sdo7pbg6bcw' then 10
    when 'growth'                         then 50
    when 'price_1tvtaip3wcr53sdoqnue1inv' then 50
    when 'price_1tvtamp3wcr53sdon4kufrvn' then 50
    when 'max'                            then -1
    when 'tenantflow_max'                 then -1
    when 'price_1tvtaqp3wcr53sdo22vayfhp' then -1
    when 'price_1tvtaup3wcr53sdo5mnmsamf' then -1
    else 1
  end;
end;
$$;
