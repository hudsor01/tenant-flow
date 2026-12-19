-- Fixture for the migration-replay gate's rent roll assertion (phase 66.5,
-- ROLL-01, ROLL-04).
--
-- LOCAL ONLY. Run by .github/workflows/migration-replay.yml after the test
-- cast is seeded (scripts/seed-test-users.ts), against the replayed EMPTY
-- database in the local container, never a linked or production project:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-rent-roll.sql
--
-- The 66.5 migrations (named by the text after the version; each is renamed
-- to its production version after the apply):
--   _rent_ledger_late_rule.sql: public.rent_charge_is_late, the one late rule.
--   _rent_roll.sql: public.get_rent_roll(p_month, p_today), the roll under
--      test.
--   _rent_late_alerts.sql: replayed with the chain and driven by the alerts
--      fixture (scripts/migration-replay-rent-late-alerts.sql), not this one.
--   _tenant_notices.sql: replayed with the chain; neither fixture drives it.
--   _rent_late_followups.sql: re-creates get_rent_roll so a line with no due
--      date is never late, as in get_lease_ledger_summary (D-05).
--   _rent_late_overflow_guard.sql: re-creates rent_charge_is_late, which the
--      roll and the ledger summary call, testing due_date < the day - grace
--      (the same rule, with nothing added to the owner's due date);
--      get_rent_roll itself is unchanged. Its CHECKs on rent_charges.due_date
--      (finite) and leases.ledger_start_date (a four-digit year) keep the
--      roll's days late and earliest month in range; the alerts fixture
--      tests them.
--   _schedule_rent_late_alerts.sql: replayed with the chain; it schedules
--      queue-rent-late-alerts (20 6 * * *) and send-rent-late-alerts-drain
--      (45 6 * * *), and a job that fires during a run sees none of this
--      fixture's rows (seeded in one transaction it rolls back).
--
-- It seeds, as postgres, inside one transaction it rolls back:
--   OWNER A, Alpha Court (active): unit 101 with L1 (active, grace 3, tracked
--     from the previous month): an opening 300 dated its ledger start, last
--     month's rent 1000 (unpaid, so late), this month's rent 1000 with a 400
--     receipt, a late fee 50, a manual charge 25 voided by its -25 reversal
--     and a credit -100, all this month; and an INACTIVE lease L8 on the same
--     unit (tracked from two months back, a 444 charge this month), never a
--     row and never the earliest month. Unit 102 with only a DRAFT lease
--     (tracked, a 600 charge this month): a Vacant row. Unit 103 with L2
--     (ended on the 10th of this month, tracked from this month's 5th, so
--     tracked for the month though its ledger starts inside it, rent 800
--     paid in full by a 500 receipt and a 300 receipt whose lease_id names
--     L1: the roll matches receipts by charge_id, so it counts on L2, and a
--     60 manual charge with NO due date, dated by its period (this month's
--     1st), unpaid: never late, so L2 is not late) and L3 (active from the
--     15th, never tracked): two rows, move-out first.
--     Unit 104, INACTIVE, with a tracked lease L7 (a 777 charge this month): no
--     row. Unit 105 with L5 (active, grace 0, tracked from the previous
--     month): last month's rent 900 paid in full, this month's 900 unpaid.
--   OWNER A, Beta House (active): unit 201 with L4, tracked only from the 1st
--     of next month (D-04 "after the month's end"), with a 70 charge this
--     month the roll must not read: untracked, so every figure is null and
--     the property's subtotal figures are null.
--   OWNER A, Gamma Lofts (INACTIVE): unit 301 with a tracked lease L6 and a
--     5000 charge this month: absent.
--   OWNER B, West Place: unit W1 with LB (active, grace 0, tracked from the
--     previous month) and this month's rent 700 unpaid.
-- Then it calls get_rent_roll as owner A (set local role authenticated plus
-- request.jwt.claims) for this month and the previous month, and
-- get_lease_ledger_summary for L2 on the same owner's day (the ledger tab's
-- late figures: they must leave the undated line out, as the roll does, D-05;
-- the summary reads receipts by lease_id, so it shows the 300 filed under L1
-- as unpaid, a legacy shape production does not hold), as owner B for
-- this month, and once with no caller (authenticated, no claims), catching the
-- error and recording its SQLSTATE.
--
-- WHY EVERY DAY IS RELATIVE. get_rent_roll bounds p_today with
-- public.owner_local_day, which falls back to the UTC day for any date more
-- than one day away, so no fixed historical day can stand for "today". Every
-- date below derives from current_date (the month starts are \gset from it).
-- Every call passes p_today = current_date + 1, the latest day
-- owner_local_day accepts, so the owner's day is always after the 1st of this
-- month: a grace-0 line due on the 1st (L5's and LB's rent) is late whatever
-- the calendar says (so L2's undated line, dated the 1st by its period, would
-- be late on every run if the roll read its period as its due date), and the
-- D-28 bound (a past month's days late count only lines due by that month's
-- end) is observable on every run. The days late themselves move with the
-- calendar, so the fixture prints the late dates (`late_on`) and the
-- assertion compares days_late with the owner's day minus them; no other
-- figure depends on the date.
--
-- It prints ONE line of JSON:
--   { "a_current", "a_previous", "l2_summary", "b_current", "anon_error",
--     "today", "late_on" }
-- scripts/migration-replay-assertions.ts (assertRentRoll, EXPECTED_RENT_ROLL)
-- holds the expected roll; keep the two in step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

select date_trunc('month', current_date)::date as m0,
       (date_trunc('month', current_date) - interval '1 month')::date as mp,
       (date_trunc('month', current_date) - interval '2 months')::date as mpp,
       (date_trunc('month', current_date) + interval '1 month')::date as mn
\gset

create temp table replay_rent_roll (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_rent_roll to authenticated;

-- The seeded owners have no plan, which allows one property
-- (get_user_plan_limits); owner A needs three. Rolled back with the rest.
update public.users set subscription_plan = 'max' where id in (:'owner_a', :'owner_b');

-- Every property and unit starts active; the inactive ones are soft-deleted
-- after their leases exist, as an owner would.
insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values
  ('e1000000-0000-4000-8000-0000000000a1', :'owner_a', 'Alpha Court', '1 Roll St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
  ('e1000000-0000-4000-8000-0000000000a2', :'owner_a', 'Beta House',  '2 Roll St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
  ('e1000000-0000-4000-8000-0000000000a3', :'owner_a', 'Gamma Lofts', '3 Roll St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
  ('e1000000-0000-4000-8000-0000000000b1', :'owner_b', 'West Place',  '4 Roll St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('e2000000-0000-4000-8000-000000000101', :'owner_a', 'e1000000-0000-4000-8000-0000000000a1', '101', 1000),
  ('e2000000-0000-4000-8000-000000000102', :'owner_a', 'e1000000-0000-4000-8000-0000000000a1', '102', 600),
  ('e2000000-0000-4000-8000-000000000103', :'owner_a', 'e1000000-0000-4000-8000-0000000000a1', '103', 800),
  ('e2000000-0000-4000-8000-000000000104', :'owner_a', 'e1000000-0000-4000-8000-0000000000a1', '104', 777),
  ('e2000000-0000-4000-8000-000000000105', :'owner_a', 'e1000000-0000-4000-8000-0000000000a1', '105', 900),
  ('e2000000-0000-4000-8000-000000000201', :'owner_a', 'e1000000-0000-4000-8000-0000000000a2', '201', 1500),
  ('e2000000-0000-4000-8000-000000000301', :'owner_a', 'e1000000-0000-4000-8000-0000000000a3', '301', 5000),
  ('e2000000-0000-4000-8000-0000000000b1', :'owner_b', 'e1000000-0000-4000-8000-0000000000b1', 'W1', 700);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('e3000000-0000-4000-8000-000000000001', :'owner_a', 'Ann', 'Alpha'),
  ('e3000000-0000-4000-8000-000000000002', :'owner_a', 'Bo',  'Alpha'),
  ('e3000000-0000-4000-8000-000000000003', :'owner_a', 'Cy',  'Alpha'),
  ('e3000000-0000-4000-8000-000000000004', :'owner_a', 'Di',  'Beta'),
  ('e3000000-0000-4000-8000-000000000005', :'owner_a', 'Ed',  'Alpha'),
  ('e3000000-0000-4000-8000-000000000006', :'owner_a', 'Gus', 'Gamma'),
  ('e3000000-0000-4000-8000-000000000007', :'owner_a', 'Hal', 'Alpha'),
  ('e3000000-0000-4000-8000-000000000008', :'owner_a', 'Ivy', 'Alpha'),
  ('e3000000-0000-4000-8000-000000000009', :'owner_a', 'Flo', 'Alpha'),
  ('e3000000-0000-4000-8000-0000000000b1', :'owner_b', 'Jo',  'West');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, grace_period_days, lease_status, ledger_start_date)
values
  -- L1: unit 101, tracked from the previous month.
  ('e4000000-0000-4000-8000-000000000001', :'owner_a', 'e2000000-0000-4000-8000-000000000101',
   'e3000000-0000-4000-8000-000000000001', :'mpp'::date, null, 1000, 1000, 3, 'active', :'mp'::date),
  -- L2: unit 103, ended on the 10th of this month, tracked from this month's
  -- 5th (a ledger start inside the month still tracks the month).
  ('e4000000-0000-4000-8000-000000000002', :'owner_a', 'e2000000-0000-4000-8000-000000000103',
   'e3000000-0000-4000-8000-000000000002', :'mpp'::date - 200, :'m0'::date + 9, 800, 800, 0, 'ended', :'m0'::date + 4),
  -- L3: unit 103, active from the 15th of this month, never tracked.
  ('e4000000-0000-4000-8000-000000000003', :'owner_a', 'e2000000-0000-4000-8000-000000000103',
   'e3000000-0000-4000-8000-000000000003', :'m0'::date + 14, null, 850, 850, 0, 'active', null),
  -- L4: Beta House unit 201, tracked from the 1st of next month.
  ('e4000000-0000-4000-8000-000000000004', :'owner_a', 'e2000000-0000-4000-8000-000000000201',
   'e3000000-0000-4000-8000-000000000004', :'mpp'::date, null, 1500, 1500, 0, 'active', :'mn'::date),
  -- L5: unit 105, grace 0, tracked from the previous month.
  ('e4000000-0000-4000-8000-000000000005', :'owner_a', 'e2000000-0000-4000-8000-000000000105',
   'e3000000-0000-4000-8000-000000000005', :'mpp'::date, null, 900, 900, 0, 'active', :'mp'::date),
  -- L6: Gamma Lofts unit 301 (the property is soft-deleted below).
  ('e4000000-0000-4000-8000-000000000006', :'owner_a', 'e2000000-0000-4000-8000-000000000301',
   'e3000000-0000-4000-8000-000000000006', :'mpp'::date, null, 5000, 5000, 0, 'active', :'mp'::date),
  -- L7: unit 104 (the unit is soft-deleted below).
  ('e4000000-0000-4000-8000-000000000007', :'owner_a', 'e2000000-0000-4000-8000-000000000104',
   'e3000000-0000-4000-8000-000000000007', :'mpp'::date, null, 777, 777, 0, 'active', :'mp'::date),
  -- L8: a soft-deleted lease on unit 101, tracked from two months back.
  ('e4000000-0000-4000-8000-000000000008', :'owner_a', 'e2000000-0000-4000-8000-000000000101',
   'e3000000-0000-4000-8000-000000000008', :'mpp'::date, null, 444, 444, 0, 'inactive', :'mpp'::date),
  -- LD: a draft lease on unit 102, tracked from this month.
  ('e4000000-0000-4000-8000-000000000009', :'owner_a', 'e2000000-0000-4000-8000-000000000102',
   'e3000000-0000-4000-8000-000000000009', :'mp'::date, null, 600, 600, 0, 'draft', :'m0'::date),
  -- LB: owner B's West Place unit W1, grace 0, tracked from the previous month.
  ('e4000000-0000-4000-8000-0000000000b1', :'owner_b', 'e2000000-0000-4000-8000-0000000000b1',
   'e3000000-0000-4000-8000-0000000000b1', :'mp'::date, null, 700, 700, 0, 'active', :'mp'::date);

-- The ledger, inserted directly as postgres (rent_charges_no_mutate blocks
-- only UPDATE and DELETE).
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  -- L1
  ('e5000000-0000-4000-8000-000000000101', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'opening', 300, :'mp'::date, :'mp'::date, 'Opening balance', null),
  ('e5000000-0000-4000-8000-000000000102', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1000, :'mp'::date, :'mp'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000103', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1000, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000104', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'late_fee', 50, null, :'m0'::date + 5, 'Late fee', null),
  ('e5000000-0000-4000-8000-000000000105', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'manual_charge', 25, null, :'m0'::date + 2, 'Key replacement', null),
  ('e5000000-0000-4000-8000-000000000106', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'manual_charge', -25, null, :'m0'::date + 2, 'Reversal', 'e5000000-0000-4000-8000-000000000105'),
  ('e5000000-0000-4000-8000-000000000107', 'e4000000-0000-4000-8000-000000000001', :'owner_a',
   'credit', -100, null, :'m0'::date + 3, 'Credit', null),
  -- L2
  ('e5000000-0000-4000-8000-000000000201', 'e4000000-0000-4000-8000-000000000002', :'owner_a',
   'rent', 800, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000202', 'e4000000-0000-4000-8000-000000000002', :'owner_a',
   'manual_charge', 60, :'m0'::date, null, 'Undated charge', null),
  -- L4 (untracked this month: never read)
  ('e5000000-0000-4000-8000-000000000401', 'e4000000-0000-4000-8000-000000000004', :'owner_a',
   'manual_charge', 70, null, :'m0'::date, 'Not yet tracked', null),
  -- L5
  ('e5000000-0000-4000-8000-000000000501', 'e4000000-0000-4000-8000-000000000005', :'owner_a',
   'rent', 900, :'mp'::date, :'mp'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000502', 'e4000000-0000-4000-8000-000000000005', :'owner_a',
   'rent', 900, :'m0'::date, :'m0'::date, 'Rent', null),
  -- L6, L7, L8, LD (never a row)
  ('e5000000-0000-4000-8000-000000000601', 'e4000000-0000-4000-8000-000000000006', :'owner_a',
   'rent', 5000, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000701', 'e4000000-0000-4000-8000-000000000007', :'owner_a',
   'rent', 777, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000801', 'e4000000-0000-4000-8000-000000000008', :'owner_a',
   'rent', 444, :'m0'::date, :'m0'::date, 'Rent', null),
  ('e5000000-0000-4000-8000-000000000901', 'e4000000-0000-4000-8000-000000000009', :'owner_a',
   'rent', 600, :'m0'::date, :'m0'::date, 'Rent', null),
  -- LB
  ('e5000000-0000-4000-8000-0000000000b1', 'e4000000-0000-4000-8000-0000000000b1', :'owner_b',
   'rent', 700, :'m0'::date, :'m0'::date, 'Rent', null);

insert into public.rent_receipts (lease_id, charge_id, owner_user_id, amount, method, received_date, description)
values
  -- L1 this month's rent, part paid.
  ('e4000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000103', :'owner_a',
   400, 'check', :'m0'::date, 'Part payment'),
  -- L2 this month's rent: 500 on L2, and 300 recorded with L1's lease_id
  -- against L2's charge (Pitfall 6: it counts toward L2, never L1).
  ('e4000000-0000-4000-8000-000000000002', 'e5000000-0000-4000-8000-000000000201', :'owner_a',
   500, 'check', :'m0'::date, 'Part payment'),
  ('e4000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000201', :'owner_a',
   300, 'cash', :'m0'::date, 'Balance, recorded on the other lease'),
  -- L5 last month's rent, paid in full.
  ('e4000000-0000-4000-8000-000000000005', 'e5000000-0000-4000-8000-000000000501', :'owner_a',
   900, 'zelle', :'mp'::date, 'Paid');

update public.units set status = 'inactive' where id = 'e2000000-0000-4000-8000-000000000104';
update public.properties set status = 'inactive' where id = 'e1000000-0000-4000-8000-0000000000a3';

-- As owner A.
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

insert into replay_rent_roll values
  ('a_current', public.get_rent_roll(:'m0'::date, current_date + 1)),
  ('a_previous', public.get_rent_roll(:'mp'::date, current_date + 1));

insert into replay_rent_roll
select 'l2_summary', jsonb_build_object('late_count', s.late_count, 'late_amount', s.late_amount)
  from public.get_lease_ledger_summary('e4000000-0000-4000-8000-000000000002', current_date + 1) s;

-- As owner B.
select set_config('request.jwt.claims', json_build_object('sub', :'owner_b', 'role', 'authenticated')::text, true) as ignored \gset

insert into replay_rent_roll values
  ('b_current', public.get_rent_roll(:'m0'::date, current_date + 1));

-- With no caller: authenticated, but no subject in the claims, so
-- auth.uid() is null and the function itself must refuse.
select set_config('request.jwt.claims', '', true) as ignored \gset

do $$
begin
  perform public.get_rent_roll(date_trunc('month', current_date)::date, current_date + 1);
  insert into replay_rent_roll values ('anon_error', to_jsonb('none'::text));
exception when others then
  insert into replay_rent_roll values ('anon_error', to_jsonb(sqlstate));
end
$$;

reset role;

insert into replay_rent_roll values
  ('today', to_jsonb(current_date)),
  ('late_on', jsonb_build_object(
     'l1', :'mp'::date + 3,
     'l5', :'m0'::date,
     'lb', :'m0'::date));

select jsonb_object_agg(label, payload)::text from replay_rent_roll;

rollback;
