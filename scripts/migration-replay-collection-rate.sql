-- Fixture for the migration-replay gate's collection-rate assertion (fix
-- list P0-2, *_collection_rate_month_lines.sql).
--
-- LOCAL ONLY. Run by .github/workflows/migration-replay.yml after the test
-- cast is seeded (scripts/seed-test-users.ts), against the replayed EMPTY
-- database in the local container, never a linked or production project:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-collection-rate.sql
--
-- get_collection_rate divided the receipts dated in a month by the tracked
-- leases' rent_amount, so it counted late payments of earlier months,
-- payments of opening lines, voided lines and reversals, left out the
-- month's other charges and credits and could pass 100.
-- _collection_rate_month_lines makes it a reader of get_rent_roll's totals:
-- scheduled = the roll's Charged floored at 0, collected = the roll's new
-- Collected (each month line's payments capped at its amount) capped at
-- scheduled, the rate from 0 to 100, and the roll's lease counts.
--
-- It seeds, as postgres, inside one transaction it rolls back, with M0 the
-- 1st of current_date's month, MP the 1st of the month before and MPP two
-- months back. Owner A's leases are active from MPP and tracked from MP
-- unless noted:
--   LA1 rent 1000: MP's rent 1000, paid by a receipt dated M0 (late); M0's
--     rent 1000, paid 1100 by a receipt dated M0 (overpaid).
--   LA2 rent 800: an opening line of 500 dated MP, paid by a receipt dated
--     M0; M0's rent 800, paid by a receipt dated MP (a prepayment).
--   LA3 rent 600: M0's rent 600, unpaid; a manual charge of 50 due M0, paid
--     by a receipt dated MP, then voided by a -50 reversal charge and a -50
--     receipt negation dated M0; a credit of -100 due M0.
--   LA4 rent 700: never tracked.
-- Owner B's LB1 rent 700, active from MPP and tracked from M0: M0's rent 700,
-- paid 700 by a receipt dated M0, and a credit of -200 due M0.
-- Then, as owner A (set local role authenticated plus request.jwt.claims),
-- it calls get_collection_rate for M0, for MP and with p_month null, and
-- get_rent_roll's totals for M0 and MP; asks get_collection_rate for owner
-- B's id, catching the error; as owner B, both months of each; and with no
-- caller (authenticated, no claims), catching the error. Every call passes
-- p_today = current_date, which owner_local_day keeps. No figure depends on
-- the day.
--
-- It prints ONE line of JSON:
--   { "a_current", "a_previous", "a_default", "b_current", "b_previous",
--     "roll_a_current", "roll_a_previous", "roll_b_current",
--     "roll_b_previous", "a_for_b_error", "anon_error" }
-- scripts/migration-replay-assertions.ts (assertCollectionRate,
-- COLLECTION_RATE_SEED, EXPECTED_COLLECTION_RATE) holds the expected
-- figures; keep the two in step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

select date_trunc('month', current_date)::date as m0,
       (date_trunc('month', current_date) - interval '1 month')::date as mp,
       (date_trunc('month', current_date) - interval '2 months')::date as mpp
\gset

create temp table replay_collection_rate (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_collection_rate to authenticated;

-- The seeded owners have no plan, which caps the units below
-- (get_user_plan_limits). Rolled back with the rest.
update public.users set subscription_plan = 'max' where id in (:'owner_a', :'owner_b');

insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values
  ('e1000000-0000-4000-8000-0000000000c1', :'owner_a', 'Rate Court', '1 Rate St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
  ('e1000000-0000-4000-8000-0000000000c2', :'owner_b', 'Rate House', '2 Rate St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('e2000000-0000-4000-8000-0000000000c1', :'owner_a', 'e1000000-0000-4000-8000-0000000000c1', 'A1', 1000),
  ('e2000000-0000-4000-8000-0000000000c2', :'owner_a', 'e1000000-0000-4000-8000-0000000000c1', 'A2', 800),
  ('e2000000-0000-4000-8000-0000000000c3', :'owner_a', 'e1000000-0000-4000-8000-0000000000c1', 'A3', 600),
  ('e2000000-0000-4000-8000-0000000000c4', :'owner_a', 'e1000000-0000-4000-8000-0000000000c1', 'A4', 700),
  ('e2000000-0000-4000-8000-0000000000c5', :'owner_b', 'e1000000-0000-4000-8000-0000000000c2', 'B1', 700);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('e3000000-0000-4000-8000-0000000000c1', :'owner_a', 'Ada', 'Rate'),
  ('e3000000-0000-4000-8000-0000000000c2', :'owner_b', 'Bo', 'Rate');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, lease_status, ledger_start_date)
values
  ('e4000000-0000-4000-8000-0000000000c1', :'owner_a', 'e2000000-0000-4000-8000-0000000000c1',
   'e3000000-0000-4000-8000-0000000000c1', :'mpp'::date, null, 1000, 1000, 'active', :'mp'::date),
  ('e4000000-0000-4000-8000-0000000000c2', :'owner_a', 'e2000000-0000-4000-8000-0000000000c2',
   'e3000000-0000-4000-8000-0000000000c1', :'mpp'::date, null, 800, 800, 'active', :'mp'::date),
  ('e4000000-0000-4000-8000-0000000000c3', :'owner_a', 'e2000000-0000-4000-8000-0000000000c3',
   'e3000000-0000-4000-8000-0000000000c1', :'mpp'::date, null, 600, 600, 'active', :'mp'::date),
  ('e4000000-0000-4000-8000-0000000000c4', :'owner_a', 'e2000000-0000-4000-8000-0000000000c4',
   'e3000000-0000-4000-8000-0000000000c1', :'mpp'::date, null, 700, 700, 'active', null),
  ('e4000000-0000-4000-8000-0000000000c5', :'owner_b', 'e2000000-0000-4000-8000-0000000000c5',
   'e3000000-0000-4000-8000-0000000000c2', :'mpp'::date, null, 700, 700, 'active', :'m0'::date);

-- The ledger, inserted directly as postgres (rent_charges_no_mutate blocks
-- only UPDATE and DELETE).
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  -- LA1
  ('e5000000-0000-4000-8000-0000000000c1', 'e4000000-0000-4000-8000-0000000000c1', :'owner_a',
   'rent', 1000, :'mp'::date, :'mp'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-0000000000c2', 'e4000000-0000-4000-8000-0000000000c1', :'owner_a',
   'rent', 1000, :'m0'::date, :'m0'::date, 'Rent', null),
  -- LA2
  ('e5000000-0000-4000-8000-0000000000c3', 'e4000000-0000-4000-8000-0000000000c2', :'owner_a',
   'opening', 500, :'mp'::date, :'mp'::date, 'Opening balance', null),
  ('e5000000-0000-4000-8000-0000000000c4', 'e4000000-0000-4000-8000-0000000000c2', :'owner_a',
   'rent', 800, :'m0'::date, :'m0'::date, 'Rent', null),
  -- LA3
  ('e5000000-0000-4000-8000-0000000000c5', 'e4000000-0000-4000-8000-0000000000c3', :'owner_a',
   'rent', 600, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-0000000000c6', 'e4000000-0000-4000-8000-0000000000c3', :'owner_a',
   'manual_charge', 50, null, :'m0'::date, 'Key replacement', null),
  ('e5000000-0000-4000-8000-0000000000c7', 'e4000000-0000-4000-8000-0000000000c3', :'owner_a',
   'manual_charge', -50, null, :'m0'::date, 'Reversal', 'e5000000-0000-4000-8000-0000000000c6'),
  ('e5000000-0000-4000-8000-0000000000c8', 'e4000000-0000-4000-8000-0000000000c3', :'owner_a',
   'credit', -100, null, :'m0'::date, 'Credit', null),
  -- LB1
  ('e5000000-0000-4000-8000-0000000000c9', 'e4000000-0000-4000-8000-0000000000c5', :'owner_b',
   'rent', 700, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-0000000000ca', 'e4000000-0000-4000-8000-0000000000c5', :'owner_b',
   'credit', -200, null, :'m0'::date, 'Credit', null);

insert into public.rent_receipts (id, lease_id, charge_id, owner_user_id, amount, method, received_date, description, reverses_id)
values
  -- LA1: last month's rent paid late, this month's overpaid.
  ('e6000000-0000-4000-8000-0000000000c1', 'e4000000-0000-4000-8000-0000000000c1', 'e5000000-0000-4000-8000-0000000000c1', :'owner_a',
   1000, 'check', :'m0'::date, 'Late payment', null),
  ('e6000000-0000-4000-8000-0000000000c2', 'e4000000-0000-4000-8000-0000000000c1', 'e5000000-0000-4000-8000-0000000000c2', :'owner_a',
   1100, 'check', :'m0'::date, 'Overpaid', null),
  -- LA2: the opening line paid this month, this month's rent prepaid.
  ('e6000000-0000-4000-8000-0000000000c3', 'e4000000-0000-4000-8000-0000000000c2', 'e5000000-0000-4000-8000-0000000000c3', :'owner_a',
   500, 'zelle', :'m0'::date, 'Opening balance paid', null),
  ('e6000000-0000-4000-8000-0000000000c4', 'e4000000-0000-4000-8000-0000000000c2', 'e5000000-0000-4000-8000-0000000000c4', :'owner_a',
   800, 'zelle', :'mp'::date, 'Prepayment', null),
  -- LA3: the voided manual charge's receipt, and its negation.
  ('e6000000-0000-4000-8000-0000000000c5', 'e4000000-0000-4000-8000-0000000000c3', 'e5000000-0000-4000-8000-0000000000c6', :'owner_a',
   50, 'cash', :'mp'::date, 'Key replacement', null),
  ('e6000000-0000-4000-8000-0000000000c6', 'e4000000-0000-4000-8000-0000000000c3', 'e5000000-0000-4000-8000-0000000000c6', :'owner_a',
   -50, 'cash', :'m0'::date, 'Reversal of receipt', 'e6000000-0000-4000-8000-0000000000c5'),
  -- LB1: this month's rent paid in full.
  ('e6000000-0000-4000-8000-0000000000c7', 'e4000000-0000-4000-8000-0000000000c5', 'e5000000-0000-4000-8000-0000000000c9', :'owner_b',
   700, 'check', :'m0'::date, 'Paid', null);

-- As owner A.
select set_config('replay.owner_a', :'owner_a', true) as ignored \gset
select set_config('replay.owner_b', :'owner_b', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

insert into replay_collection_rate
select 'a_current', to_jsonb(r) from public.get_collection_rate(:'owner_a'::uuid, :'m0'::date, current_date) r;
insert into replay_collection_rate
select 'a_previous', to_jsonb(r) from public.get_collection_rate(:'owner_a'::uuid, :'mp'::date, current_date) r;
insert into replay_collection_rate
select 'a_default', to_jsonb(r) from public.get_collection_rate(:'owner_a'::uuid, null, current_date) r;

-- The roll's totals, for the same months on the same day.
insert into replay_collection_rate
select label, jsonb_build_object(
         'charged', t -> 'charged',
         'received', t -> 'received',
         'collected', t -> 'collected',
         'tracked_leases', t -> 'tracked_leases',
         'untracked_leases', t -> 'untracked_leases')
  from (values
          ('roll_a_current', public.get_rent_roll(:'m0'::date, current_date) -> 'totals'),
          ('roll_a_previous', public.get_rent_roll(:'mp'::date, current_date) -> 'totals')
       ) as v(label, t);

-- Owner A asking for owner B's rate.
do $$
begin
  perform public.get_collection_rate(current_setting('replay.owner_b')::uuid, null, current_date);
  insert into replay_collection_rate values ('a_for_b_error', to_jsonb('none'::text));
exception when others then
  insert into replay_collection_rate values ('a_for_b_error', to_jsonb(sqlstate));
end
$$;

-- As owner B.
select set_config('request.jwt.claims', json_build_object('sub', :'owner_b', 'role', 'authenticated')::text, true) as ignored \gset

insert into replay_collection_rate
select 'b_current', to_jsonb(r) from public.get_collection_rate(:'owner_b'::uuid, :'m0'::date, current_date) r;
insert into replay_collection_rate
select 'b_previous', to_jsonb(r) from public.get_collection_rate(:'owner_b'::uuid, :'mp'::date, current_date) r;

insert into replay_collection_rate
select label, jsonb_build_object(
         'charged', t -> 'charged',
         'received', t -> 'received',
         'collected', t -> 'collected',
         'tracked_leases', t -> 'tracked_leases',
         'untracked_leases', t -> 'untracked_leases')
  from (values
          ('roll_b_current', public.get_rent_roll(:'m0'::date, current_date) -> 'totals'),
          ('roll_b_previous', public.get_rent_roll(:'mp'::date, current_date) -> 'totals')
       ) as v(label, t);

-- With no caller: authenticated, but no subject in the claims, so
-- auth.uid() is null and the guard itself must refuse.
select set_config('request.jwt.claims', '', true) as ignored \gset

do $$
begin
  perform public.get_collection_rate(current_setting('replay.owner_a')::uuid, null, current_date);
  insert into replay_collection_rate values ('anon_error', to_jsonb('none'::text));
exception when others then
  insert into replay_collection_rate values ('anon_error', to_jsonb(sqlstate));
end
$$;

reset role;

select jsonb_object_agg(label, payload)::text from replay_collection_rate;

rollback;
