-- Fixture for the migration-replay gate's owner-day and js_trim assertion.
--
-- Run by .github/workflows/migration-replay.yml after the test cast is seeded,
-- against the replayed EMPTY database only:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-local-day-and-trim.sql
--
-- 20261203000149..20261203010229 (A1-A3) move fifteen owner RPCs onto the
-- owner's day: each takes `p_today date default current_date` last and reads
-- the day only through public.owner_local_day(p_today), which keeps the
-- browser's day when it is within one day of the UTC day and falls back to
-- the UTC day otherwise. 20261203022837 (B) adds public.js_trim, trims
-- units.unit_number and properties.name in BEFORE triggers, and rebuilds
-- units_property_unit_number_key on lower(public.js_trim(unit_number)).
--
-- WHY THE DAYS ARE RELATIVE. The clamp makes any far date the fallback case,
-- so a fixed historical p_today cannot drive a window here. Every day below is
-- current_date - 1 or + 1 (inside the bound) or '1999-01-01' / null (outside
-- it), and every payload records an offset from current_date, never a date.
--
-- Inside one transaction it rolls back:
--   - as postgres: owner_local_day for -1, +1, a far date and null;
--   - as owner A (authenticated): get_financial_overview's window end and a
--     receipt reversal's date, each for p_today = current_date - 1 and for
--     '1999-01-01';
--   - as owner A: a unit insert with a trailing tab (the trigger and the
--     index both call public.js_trim as the writing role, so this is the
--     insert that needs js_trim's EXECUTE grant to authenticated, U-4), a
--     leading no-break-space variant of the same number (refused 23505 on
--     units_property_unit_number_key), and a property name with a trailing
--     ideographic space;
--   - as postgres: EXECUTE for PUBLIC, anon, authenticated and service_role
--     on every new signature, js_trim, owner_local_day and the two trim
--     trigger functions, and how many of the fifteen old identities remain.
-- It prints ONE line of JSON. scripts/migration-replay-assertions.ts
-- (assertLocalDayAndTrim) holds the expected outcome of every case; keep the
-- two in step.
--
-- service_role reads true on every function here but get_collection_rate,
-- unlike production: the local stack's default privileges grant EXECUTE on
-- each new public function to anon, authenticated and service_role, and the
-- migrations revoke only PUBLIC, anon and (where it is not granted)
-- authenticated. _collection_rate_month_lines (fix list P0-2) drops and
-- creates get_collection_rate again and revokes service_role too, so its ACL
-- is production's on any stack. Production has no default privileges for
-- functions, so there only the explicit grants hold.
-- The same default makes authenticated's EXECUTE on js_trim hold here even
-- without the migration's grant line; the grant line itself is pinned by
-- lease-lifecycle-activity-parity.test.ts. What this fixture proves is that
-- the trigger and the index run for an authenticated writer and trim as
-- designed, and that a revoke from authenticated would surface as 42501.
--
-- Pure ASCII: the tab, the no-break space (U+00A0) and the ideographic space
-- (U+3000) are written as E-string escapes.

\set ON_ERROR_STOP on
\set QUIET on

begin;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset

create temp table replay_local_day (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_local_day to authenticated;

-- Owner A is seeded active with no plan (one property, five units). Max lifts
-- the plan-limit triggers out of the way of the second property and the
-- units below; the subscription stays active, so the write guard admits it.
update public.users set subscription_plan = 'max' where id = :'owner_a';

-- -----------------------------------------------------------------------------
-- The clamp (as postgres: owner_local_day has no grant to anon or
-- authenticated)
-- -----------------------------------------------------------------------------
insert into replay_local_day values
  ('day-minus', jsonb_build_object('offset', public.owner_local_day(current_date - 1) - current_date)),
  ('day-plus',  jsonb_build_object('offset', public.owner_local_day(current_date + 1) - current_date)),
  ('day-far',   jsonb_build_object('offset', public.owner_local_day('1999-01-01') - current_date)),
  ('day-null',  jsonb_build_object('offset', public.owner_local_day(null) - current_date));

-- -----------------------------------------------------------------------------
-- A minimal ledger for owner A, written as postgres as the billing-insights
-- fixture writes its own: one active lease, one charge, two receipts.
-- -----------------------------------------------------------------------------
insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type)
values ('e1000000-0000-4000-8000-00000000a001', :'owner_a', 'Local Day A', '1 Local Day St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values ('e2000000-0000-4000-8000-00000000a001', :'owner_a', 'e1000000-0000-4000-8000-00000000a001', 'L1', 1000);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values ('e3000000-0000-4000-8000-00000000a001', :'owner_a', 'Lou', 'Day');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, lease_status, ledger_start_date)
values ('e4000000-0000-4000-8000-00000000a001', :'owner_a', 'e2000000-0000-4000-8000-00000000a001',
        'e3000000-0000-4000-8000-00000000a001', '2026-01-01', '2026-12-31', 1000, 1000, 'active', '2026-01-01');

insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description)
values ('e5000000-0000-4000-8000-00000000a001', 'e4000000-0000-4000-8000-00000000a001', :'owner_a',
        'rent', 1000.00, '2026-01-01', '2026-01-01', 'Monthly rent');

insert into public.rent_receipts (id, charge_id, lease_id, owner_user_id, amount, method, received_date)
values
  ('e6000000-0000-4000-8000-00000000a001', 'e5000000-0000-4000-8000-00000000a001',
   'e4000000-0000-4000-8000-00000000a001', :'owner_a', 400.00, 'check', '2026-01-03'),
  ('e6000000-0000-4000-8000-00000000a002', 'e5000000-0000-4000-8000-00000000a001',
   'e4000000-0000-4000-8000-00000000a001', :'owner_a', 600.00, 'check', '2026-01-04');

-- -----------------------------------------------------------------------------
-- Owner A, as PostgREST would call for the app
-- -----------------------------------------------------------------------------
select set_config('replay.owner_a', :'owner_a', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner    uuid := current_setting('replay.owner_a')::uuid;
  v_property constant uuid := 'e1000000-0000-4000-8000-00000000a001';
  v_window   text;
  v_stored   text;
  v_constraint text;
begin
  -- The window end get_financial_overview echoes, 'YYYY-MM-DD/YYYY-MM-DD'.
  v_window := public.get_financial_overview(v_owner, null::date, null::date, p_today => current_date - 1)
    -> 'lease_profitability' ->> 'window';
  insert into replay_local_day values ('overview-window-in-range',
    jsonb_build_object('offset', split_part(v_window, '/', 2)::date - current_date));
  v_window := public.get_financial_overview(v_owner, null::date, null::date, p_today => '1999-01-01')
    -> 'lease_profitability' ->> 'window';
  insert into replay_local_day values ('overview-window-far',
    jsonb_build_object('offset', split_part(v_window, '/', 2)::date - current_date));

  -- Each reversal row is dated on the owner's day.
  perform public.reverse_receipt('e6000000-0000-4000-8000-00000000a001', p_today => current_date - 1);
  perform public.reverse_receipt('e6000000-0000-4000-8000-00000000a002', p_today => '1999-01-01');
  insert into replay_local_day
  select 'reversal-in-range', jsonb_build_object('offset', r.received_date - current_date)
  from public.rent_receipts r where r.reverses_id = 'e6000000-0000-4000-8000-00000000a001';
  insert into replay_local_day
  select 'reversal-far', jsonb_build_object('offset', r.received_date - current_date)
  from public.rent_receipts r where r.reverses_id = 'e6000000-0000-4000-8000-00000000a002';

  -- A trailing tab: stored trimmed. Needs js_trim's EXECUTE for authenticated.
  begin
    insert into public.units (owner_user_id, property_id, unit_number, rent_amount)
    values (v_owner, v_property, E'4B\t', 900)
    returning unit_number into v_stored;
    insert into replay_local_day values ('unit-insert-tab',
      jsonb_build_object('state', '00000', 'stored', v_stored));
  exception when others then
    insert into replay_local_day values ('unit-insert-tab',
      jsonb_build_object('state', SQLSTATE, 'stored', null));
  end;

  -- A leading no-break space and another case: the same number after
  -- lower(js_trim(..)), so the unique index refuses it.
  begin
    insert into public.units (owner_user_id, property_id, unit_number, rent_amount)
    values (v_owner, v_property, E'\u00a04b', 900);
    insert into replay_local_day values ('unit-insert-nbsp-variant',
      jsonb_build_object('state', '00000', 'constraint', null));
  exception when others then
    get stacked diagnostics v_constraint = constraint_name;
    insert into replay_local_day values ('unit-insert-nbsp-variant',
      jsonb_build_object('state', SQLSTATE, 'constraint', nullif(v_constraint, '')));
  end;

  -- A trailing ideographic space on a property name: stored trimmed.
  begin
    insert into public.properties (owner_user_id, name, address_line1, city, state, postal_code, property_type)
    values (v_owner, E'Trim Guard\u3000', '2 Local Day St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY')
    returning name into v_stored;
    insert into replay_local_day values ('property-name-trim',
      jsonb_build_object('state', '00000', 'stored', v_stored));
  exception when others then
    insert into replay_local_day values ('property-name-trim',
      jsonb_build_object('state', SQLSTATE, 'stored', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- The catalog (as postgres): EXECUTE on every new signature, and the old
-- identities A1-A3 drop
-- -----------------------------------------------------------------------------
insert into replay_local_day
select 'privileges-' || s.name,
  case when to_regprocedure(s.sig) is null then jsonb_build_object('exists', false)
  else jsonb_build_object(
    'exists', true,
    'public', has_function_privilege('public', to_regprocedure(s.sig), 'execute'),
    'anon', has_function_privilege('anon', to_regprocedure(s.sig), 'execute'),
    'authenticated', has_function_privilege('authenticated', to_regprocedure(s.sig), 'execute'),
    'service_role', has_function_privilege('service_role', to_regprocedure(s.sig), 'execute'))
  end
from (values
  ('get_dashboard_data_v2', 'public.get_dashboard_data_v2(uuid,date)'),
  ('get_dashboard_stats', 'public.get_dashboard_stats(uuid,date)'),
  ('get_dashboard_time_series', 'public.get_dashboard_time_series(uuid,text,integer,date)'),
  ('get_lease_stats', 'public.get_lease_stats(uuid,date)'),
  ('calculate_monthly_metrics', 'public.calculate_monthly_metrics(uuid,date)'),
  ('get_expense_summary', 'public.get_expense_summary(uuid,date,date,date)'),
  ('get_financial_overview', 'public.get_financial_overview(uuid,date,date,date)'),
  ('get_revenue_trends_optimized', 'public.get_revenue_trends_optimized(uuid,integer,date)'),
  ('get_occupancy_trends_optimized', 'public.get_occupancy_trends_optimized(uuid,integer,date)'),
  ('get_maintenance_analytics', 'public.get_maintenance_analytics(uuid,date)'),
  -- 20261208125834 replaced the p_today signature with one that adds the
  -- keyset arguments; its grants are the p_today one's.
  ('get_property_performance_analytics', 'public.get_property_performance_analytics(uuid,uuid,text,integer,date,boolean,uuid)'),
  ('get_collection_rate', 'public.get_collection_rate(uuid,date,date)'),
  ('get_lease_ledger_summary', 'public.get_lease_ledger_summary(uuid,date)'),
  ('reverse_charge', 'public.reverse_charge(uuid,date)'),
  ('reverse_receipt', 'public.reverse_receipt(uuid,date)'),
  ('owner_local_day', 'public.owner_local_day(date)'),
  ('js_trim', 'public.js_trim(text)'),
  ('normalize_unit_number', 'public.normalize_unit_number()'),
  ('normalize_property_name', 'public.normalize_property_name()')
) as s(name, sig);

insert into replay_local_day
select 'old-signatures-present', jsonb_build_object(
  'count', count(*),
  'present', string_agg(o.sig, ', ' order by o.sig))
from (values
  ('public.get_dashboard_data_v2(uuid)'),
  ('public.get_dashboard_stats(uuid)'),
  ('public.get_dashboard_time_series(uuid,text,integer)'),
  ('public.get_lease_stats(uuid)'),
  ('public.calculate_monthly_metrics(uuid)'),
  ('public.get_expense_summary(uuid,date,date)'),
  ('public.get_financial_overview(uuid,date,date)'),
  ('public.get_revenue_trends_optimized(uuid,integer)'),
  ('public.get_occupancy_trends_optimized(uuid,integer)'),
  ('public.get_maintenance_analytics(uuid)'),
  ('public.get_property_performance_analytics(uuid,uuid,text,integer)'),
  ('public.get_property_performance_analytics(uuid,uuid,text,integer,date)'),
  ('public.get_collection_rate(uuid,date)'),
  ('public.get_lease_ledger_summary(uuid)'),
  ('public.reverse_charge(uuid)'),
  ('public.reverse_receipt(uuid)')
) as o(sig)
where to_regprocedure(o.sig) is not null;

select jsonb_object_agg(label, payload)::text from replay_local_day;

rollback;
