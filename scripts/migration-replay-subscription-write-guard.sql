-- Fixture for the migration-replay gate's subscription write-guard assertion.
--
-- Run by .github/workflows/migration-replay.yml after the test cast is seeded,
-- against the replayed EMPTY database only:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-subscription-write-guard.sql
--
-- 20261129032703_owner_writes_require_active_plan.sql refuses new owner records
-- to a non-admin whose subscription_status the proxy does not admit (QA
-- 2026-11-28 B-01). This fixture, inside one transaction it rolls back:
--   - lapses owner B to a canceled Max subscription (status canceled, plan slug
--     kept, as customer-subscription-deleted.ts writes it) and the admin to a
--     canceled one with no plan; owner A stays active;
--   - as owner A: owner_can_write() and a property insert;
--   - as owner B (canceled): owner_can_write(), inserts into properties, units,
--     tenants, leases and vendors, the four owner RPCs that insert as postgres
--     (bulk_import_create_lease, create_application_link, start_lease_ledger,
--     create_expense_recurrence),
--     an upload to tenant-documents and one to avatars, an UPDATE of its
--     property and a DELETE of its vendor, and the e-sign meter;
--   - as owner B past_due (dunning grace): a tenant insert;
--   - as the admin (canceled): owner_can_write() and a property insert;
--   - as postgres: get_user_plan_limits and get_owner_storage_limit_gb for each
--     status and plan that matters, the e-sign meter for each plan (as owner
--     A), every restrictive INSERT policy's table and expression, and the two
--     new functions' privileges.
-- It prints ONE line of JSON. scripts/migration-replay-assertions.ts
-- (assertSubscriptionWriteGuard) holds the expected outcome of every case;
-- keep the two in step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

-- An ended plan becomes 'free' for an owner this small (the Free plan's
-- move_ended_plan_to_free trigger). The cases below need one that stays ended,
-- as a larger owner's does, so the trigger is off until the Free plan's own cases.
alter table public.users disable trigger move_ended_plan_to_free;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset
select id as admin_id from auth.users where email = 'e2e-admin@tenantflow.app' \gset

create temp table replay_guard (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_guard to authenticated;

update public.users set subscription_status = 'canceled', subscription_plan = 'max'
where id = :'owner_b';
update public.users set subscription_status = 'canceled', subscription_plan = null
where id = :'admin_id';

-- Owner B's existing records, written as postgres (before the lapse they
-- would have been written by the owner).
-- The property is soft-deleted ('inactive'), which enforce_property_plan_limit
-- does not count: with an active one, owner B (now on the no-plan tier's one
-- property) would be refused by that BEFORE INSERT trigger before the policy
-- is reached, and b-insert-property would not test the policy. It is set to
-- active, as the server, before b-insert-unit: an owner cannot add a unit to a
-- deleted property (20261230185101), a refusal that would come first.
insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values ('c1000000-0000-4000-8000-00000000b001', :'owner_b', 'Guard B', '1 Guard St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'inactive');
insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values ('c2000000-0000-4000-8000-00000000b001', :'owner_b', 'c1000000-0000-4000-8000-00000000b001', 'B1', 900);
insert into public.tenants (id, owner_user_id, first_name, last_name)
values ('c3000000-0000-4000-8000-00000000b001', :'owner_b', 'Gus', 'Guard');
insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, lease_status)
values ('c4000000-0000-4000-8000-00000000b001', :'owner_b', 'c2000000-0000-4000-8000-00000000b001',
        'c3000000-0000-4000-8000-00000000b001', '2026-01-01', '2026-12-31', 900, 900, 'draft');
insert into public.vendors (id, owner_user_id, name, trade)
values ('c5000000-0000-4000-8000-00000000b001', :'owner_b', 'Guard Plumbing', 'plumbing');

select set_config('replay.owner_a', :'owner_a', true) as ignored \gset
select set_config('replay.owner_b', :'owner_b', true) as ignored \gset
select set_config('replay.admin_id', :'admin_id', true) as ignored \gset

-- -----------------------------------------------------------------------------
-- Owner A, active
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner uuid := current_setting('replay.owner_a')::uuid;
begin
  insert into replay_guard values ('a-can-write', jsonb_build_object('value', public.owner_can_write()));
  begin
    insert into public.properties (owner_user_id, name, address_line1, city, state, postal_code, property_type)
    values (v_owner, 'Guard A', '2 Guard St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');
    insert into replay_guard values ('a-insert-property', jsonb_build_object('state', '00000', 'message', null, 'hint', null));
  exception when others then
    insert into replay_guard values ('a-insert-property', jsonb_build_object('state', SQLSTATE, 'message', SQLERRM, 'hint', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Owner B, canceled (Max slug kept)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_b', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner    uuid := current_setting('replay.owner_b')::uuid;
  v_property constant uuid := 'c1000000-0000-4000-8000-00000000b001';
  v_unit     constant uuid := 'c2000000-0000-4000-8000-00000000b001';
  v_tenant   constant uuid := 'c3000000-0000-4000-8000-00000000b001';
  v_lease    constant uuid := 'c4000000-0000-4000-8000-00000000b001';
  v_vendor   constant uuid := 'c5000000-0000-4000-8000-00000000b001';
  v_rows     integer;
  v_hint     text;
  v_claims   constant text := current_setting('request.jwt.claims');
  c          record;
begin
  insert into replay_guard values ('b-can-write', jsonb_build_object('value', public.owner_can_write()));

  for c in
    select * from (values
      ('b-insert-property',
       format('insert into public.properties (owner_user_id, name, address_line1, city, state, postal_code, property_type) values (%L, %L, %L, %L, %L, %L, %L)',
              v_owner, 'Guard B2', '3 Guard St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY')),
      ('b-insert-unit',
       format('insert into public.units (owner_user_id, property_id, unit_number, rent_amount) values (%L, %L, %L, 900)',
              v_owner, v_property, 'B2')),
      ('b-insert-tenant',
       format('insert into public.tenants (owner_user_id, first_name, last_name) values (%L, %L, %L)',
              v_owner, 'Gia', 'Guard')),
      ('b-insert-lease',
       format('insert into public.leases (owner_user_id, unit_id, primary_tenant_id, start_date, end_date, rent_amount, security_deposit, lease_status) values (%L, %L, %L, %L, %L, 900, 900, %L)',
              v_owner, v_unit, v_tenant, '2027-01-01', '2027-12-31', 'draft')),
      ('b-insert-vendor',
       format('insert into public.vendors (owner_user_id, name, trade) values (%L, %L, %L)',
              v_owner, 'Guard Electric', 'electrical')),
      ('b-bulk-import-lease',
       format('select public.bulk_import_create_lease(%L, %L, %L, %L, 900, 900, 1)',
              v_unit, v_tenant, '2028-01-01', '2028-12-31')),
      ('b-create-application-link',
       format('select * from public.create_application_link(%L, 30)', v_unit)),
      ('b-start-lease-ledger',
       format('select public.start_lease_ledger(%L, %L, 0)', v_lease, '2026-01-01')),
      ('b-create-expense-recurrence',
       format('select public.create_expense_recurrence(%L, null, %L, null, 100, null, %L, current_date, null, current_date)',
              v_property, 'insurance', 'monthly')),
      ('b-upload-tenant-document',
       format('insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
              'tenant-documents', 'property/' || v_property || '/guard.pdf', v_owner)),
      ('b-upload-avatar',
       format('insert into storage.objects (bucket_id, name, owner) values (%L, %L, %L)',
              'avatars', v_owner || '/avatar.png', v_owner))
    ) as t(label, stmt)
  loop
    if c.label = 'b-insert-unit' then
      perform set_config('role', 'postgres', true);
      perform set_config('request.jwt.claims', '', true);
      update public.properties set status = 'active' where id = v_property;
      perform set_config('request.jwt.claims', v_claims, true);
      perform set_config('role', 'authenticated', true);
    end if;
    begin
      execute c.stmt;
      insert into replay_guard values (c.label, jsonb_build_object('state', '00000', 'message', null, 'hint', null));
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      insert into replay_guard values (c.label,
        jsonb_build_object('state', SQLSTATE, 'message', SQLERRM, 'hint', nullif(v_hint, '')));
    end;
  end loop;

  -- Correcting and removing existing records stays open.
  begin
    update public.properties set name = 'Guard B renamed' where id = v_property;
    get diagnostics v_rows = row_count;
    insert into replay_guard values ('b-update-property', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_guard values ('b-update-property', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;
  begin
    delete from public.vendors where id = v_vendor;
    get diagnostics v_rows = row_count;
    insert into replay_guard values ('b-delete-vendor', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_guard values ('b-delete-vendor', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  insert into replay_guard
  select 'b-esign-usage', jsonb_build_object('used', u.used, 'cap', u.cap, 'unlimited', u.unlimited)
  from public.get_esign_usage_current_month() u;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Owner B, past_due (dunning grace: the proxy admits it, so writes stay open)
-- -----------------------------------------------------------------------------
update public.users set subscription_status = 'past_due' where id = :'owner_b';
set local role authenticated;

do $$
declare
  v_owner uuid := current_setting('replay.owner_b')::uuid;
begin
  begin
    insert into public.tenants (owner_user_id, first_name, last_name) values (v_owner, 'Pat', 'Due');
    insert into replay_guard values ('b-past-due-insert-tenant', jsonb_build_object('state', '00000', 'message', null, 'hint', null));
  exception when others then
    insert into replay_guard values ('b-past-due-insert-tenant', jsonb_build_object('state', SQLSTATE, 'message', SQLERRM, 'hint', null));
  end;
  insert into replay_guard
  select 'b-past-due-esign-usage', jsonb_build_object('used', u.used, 'cap', u.cap, 'unlimited', u.unlimited)
  from public.get_esign_usage_current_month() u;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- The admin, canceled with no plan: admins bypass the gate
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'admin_id', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner uuid := current_setting('replay.admin_id')::uuid;
begin
  insert into replay_guard values ('admin-can-write', jsonb_build_object('value', public.owner_can_write()));
  begin
    insert into public.properties (owner_user_id, name, address_line1, city, state, postal_code, property_type)
    values (v_owner, 'Guard Admin', '4 Guard St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');
    insert into replay_guard values ('admin-insert-property', jsonb_build_object('state', '00000', 'message', null, 'hint', null));
  exception when others then
    insert into replay_guard values ('admin-insert-property', jsonb_build_object('state', SQLSTATE, 'message', SQLERRM, 'hint', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Plan limits and the e-sign meter for each status and plan (as postgres; the
-- meter as owner A, whose row this rewrites between calls)
-- -----------------------------------------------------------------------------
update public.users set subscription_status = 'canceled', subscription_plan = 'max' where id = :'owner_b';

insert into replay_guard
select 'limits-canceled-max', jsonb_build_object(
  'properties', l.properties_limit, 'units', l.units_limit, 'is_admin', l.is_admin,
  'storage_gb', public.get_owner_storage_limit_gb(:'owner_b'))
from public.get_user_plan_limits(:'owner_b') l;

insert into replay_guard
select 'limits-admin', jsonb_build_object(
  'properties', l.properties_limit, 'units', l.units_limit, 'is_admin', l.is_admin,
  'storage_gb', public.get_owner_storage_limit_gb(:'admin_id'))
from public.get_user_plan_limits(:'admin_id') l;

select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset

do $$
declare
  v_owner uuid := current_setting('replay.owner_a')::uuid;
  c       record;
begin
  for c in
    select * from (values
      ('active-max', 'active', 'max'),
      ('trialing-max-price', 'trialing', 'price_1TVTaQP3WCR53Sdo22VAYfhp'),
      ('past-due-max', 'past_due', 'max'),
      ('active-growth', 'active', 'growth'),
      ('trialing-growth-price', 'trialing', 'price_1TVTaMP3WCR53SdoN4kufrVn'),
      ('canceled-growth', 'canceled', 'growth'),
      ('active-starter', 'active', 'starter'),
      ('expired-no-plan', 'expired', null),
      ('trialing-no-plan', 'trialing', null),
      ('no-status-growth', null, 'growth'),
      ('free-growth', 'free', 'growth')
    ) as t(label, status, plan)
  loop
    update public.users set subscription_status = c.status, subscription_plan = c.plan where id = v_owner;
    insert into replay_guard
    select 'limits-' || c.label, jsonb_build_object(
      'properties', l.properties_limit, 'units', l.units_limit, 'is_admin', l.is_admin,
      'storage_gb', public.get_owner_storage_limit_gb(v_owner))
    from public.get_user_plan_limits(v_owner) l;
    insert into replay_guard
    select 'esign-' || c.label, jsonb_build_object('used', u.used, 'cap', u.cap, 'unlimited', u.unlimited)
    from public.get_esign_usage_current_month() u;
  end loop;
end
$$;

-- -----------------------------------------------------------------------------
-- The Free plan: its status admits writes, and an ended plan becomes it only
-- for an owner with up to 3 properties and 3 units
-- -----------------------------------------------------------------------------
insert into replay_guard
select 'free-can-write', jsonb_build_object('value', public.owner_plan_admits(:'owner_a'));

alter table public.users enable trigger move_ended_plan_to_free;

update public.users set subscription_status = 'active', subscription_plan = 'max' where id = :'owner_b';
update public.users set subscription_status = 'canceled' where id = :'owner_b';
insert into replay_guard
select 'ended-small', jsonb_build_object('status', u.subscription_status)
from public.users u where u.id = :'owner_b';

update public.users set subscription_status = 'active' where id = :'owner_b';
insert into public.properties (owner_user_id, name, address_line1, city, state, postal_code, property_type)
select :'owner_b', 'Guard Free ' || n, n || ' Free St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY'
from generate_series(1, 4) as n;
update public.users set subscription_status = 'canceled' where id = :'owner_b';
insert into replay_guard
select 'ended-large', jsonb_build_object('status', u.subscription_status)
from public.users u where u.id = :'owner_b';

update public.users set subscription_status = 'active' where id = :'admin_id';
update public.users set subscription_status = 'canceled' where id = :'admin_id';
insert into replay_guard
select 'ended-admin', jsonb_build_object('status', u.subscription_status)
from public.users u where u.id = :'admin_id';

-- -----------------------------------------------------------------------------
-- The catalog: every restrictive INSERT policy, and the two functions
-- -----------------------------------------------------------------------------
insert into replay_guard
select 'policies', coalesce(jsonb_object_agg(
  c.relnamespace::regnamespace::text || '.' || c.relname,
  jsonb_build_object(
    'permissive', p.polpermissive,
    'command', p.polcmd::text,
    'roles', (select jsonb_agg(r.rolname order by r.rolname) from pg_roles r where r.oid = any (p.polroles)),
    'check', pg_get_expr(p.polwithcheck, p.polrelid))), '{}'::jsonb)
from pg_policy p
join pg_class c on c.oid = p.polrelid
where p.polname = c.relname || '_insert_requires_active_plan';

insert into replay_guard
select 'privileges-' || p.proname, jsonb_build_object(
  'acl', p.proacl::text,
  'volatility', p.provolatile::text,
  'security_definer', p.prosecdef,
  'config', to_jsonb(p.proconfig))
from pg_proc p
where p.oid in ('public.owner_can_write()'::regprocedure, 'public.assert_owner_can_write()'::regprocedure);

select jsonb_object_agg(label, payload)::text from replay_guard;

rollback;
