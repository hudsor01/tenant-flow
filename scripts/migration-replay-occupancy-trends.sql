-- Fixture for the migration-replay gate's occupancy-trends assertion
-- (*_occupancy_trends_calendar_months.sql, the sibling of fix list P0-3).
--
-- LOCAL ONLY. Run by .github/workflows/migration-replay.yml after the test
-- cast is seeded (scripts/seed-test-users.ts), against the replayed EMPTY
-- database in the local container, never a linked or production project:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-occupancy-trends.sql
--
-- get_occupancy_trends_optimized used rolling windows that start on today's
-- day of the month, each labelled with the month it starts in, so from the
-- 2nd of a month a lease starting on a month's 1st marked its unit occupied
-- in the month before. _occupancy_trends_calendar_months makes its months
-- calendar months: this month stays the stored occupancy, and each past
-- month counts the counted units with a lease running on its last day,
-- dashboard_lease_position's rule on that day.
--
-- It seeds, as postgres, inside one transaction it rolls back, owner A's
-- Occupancy Court, units Q1..Q6, with days relative to M0 (the 1st of
-- current_date's month) and M-n (the 1st of the month n months back):
--   OA  Q1 active      M0 ..                 (from this month's 1st)
--   OB  Q2 ended       M-6 .. M-3 + 14       (ends on the 15th of M-3)
--   OC  Q2 active      M-3 + 15 ..           (the renewal, from the 16th)
--   OD  Q3 ended       M-8 .. M-5 + 9        (ends on the 10th of M-5)
--   OI  Q3 active      M-1 - 1 ..            (from M-2's last day)
--   OE  Q5 terminated  M-9 .. M-2 + 9        (ended early on the 10th)
--   OJ  Q6 expired     M-11 .. M-6 - 1       (ends on M-7's last day)
--   OH  Q6 active      M-1 + 19 ..           (from the 20th of M-1)
--   OG  Q6 draft       M-4 ..                (a draft never ran)
--   OF  Q4 active      M-11 ..               (Q4 is soft-deleted after the
--                                             leases exist)
-- and, after the leases, the stored occupancy: Q1 and Q2 occupied, Q3, Q5
-- and Q6 available, Q4 inactive (2 of the 5 counted units, where today's
-- leases would give 4). As postgres it reads dashboard_lease_position for
-- owner A on the last day of each of the 11 months before M0. Then, as owner
-- A (set local role authenticated plus request.jwt.claims), it calls
-- get_occupancy_trends_optimized(owner A, 12, current_date) and
-- get_dashboard_data_v2(owner A, current_date), and, in a block that catches
-- the error, get_occupancy_trends_optimized for owner B. The months move
-- with the calendar, so the fixture prints current_date as `today` and the
-- assertion models every row from it.
--
-- It prints ONE line of JSON:
--   { "today", "trends_a", "position_months_a", "dashboard_tile_a",
--     "dashboard_occupancy_a", "guard_refuses_another_owner" }
-- scripts/migration-replay-assertions.ts (assertOccupancyTrends,
-- expectedOccupancyTrends) holds the expected rows; keep the two in step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

select date_trunc('month', current_date)::date as m0,
       (date_trunc('month', current_date) - interval '1 month')::date as m1,
       (date_trunc('month', current_date) - interval '2 months')::date as m2,
       (date_trunc('month', current_date) - interval '3 months')::date as m3,
       (date_trunc('month', current_date) - interval '4 months')::date as m4,
       (date_trunc('month', current_date) - interval '5 months')::date as m5,
       (date_trunc('month', current_date) - interval '6 months')::date as m6,
       (date_trunc('month', current_date) - interval '8 months')::date as m8,
       (date_trunc('month', current_date) - interval '9 months')::date as m9,
       (date_trunc('month', current_date) - interval '11 months')::date as m11
\gset

create temp table replay_occupancy_trends (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_occupancy_trends to authenticated;

-- The seeded owners have no plan, which caps the units below
-- (get_user_plan_limits). Rolled back with the rest.
update public.users set subscription_plan = 'max' where id = :'owner_a';

insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values ('e7000000-0000-4000-8000-0000000000e1', :'owner_a', 'Occupancy Court', '2 Month St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('e8000000-0000-4000-8000-0000000000e1', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q1', 1000),
  ('e8000000-0000-4000-8000-0000000000e2', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q2', 1000),
  ('e8000000-0000-4000-8000-0000000000e3', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q3', 1000),
  ('e8000000-0000-4000-8000-0000000000e4', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q4', 1000),
  ('e8000000-0000-4000-8000-0000000000e5', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q5', 1000),
  ('e8000000-0000-4000-8000-0000000000e6', :'owner_a', 'e7000000-0000-4000-8000-0000000000e1', 'Q6', 1000);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('e9000000-0000-4000-8000-0000000000e1', :'owner_a', 'Ada', 'Occupant'),
  ('e9000000-0000-4000-8000-0000000000e2', :'owner_a', 'Ben', 'Occupant');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, lease_status)
values
  -- OA: Q1, from this month's 1st.
  ('ea000000-0000-4000-8000-0000000000e1', :'owner_a', 'e8000000-0000-4000-8000-0000000000e1',
   'e9000000-0000-4000-8000-0000000000e1', :'m0'::date, null, 1000, 1000, 'active'),
  -- OB: Q2, M-6 to the 15th of M-3.
  ('ea000000-0000-4000-8000-0000000000e2', :'owner_a', 'e8000000-0000-4000-8000-0000000000e2',
   'e9000000-0000-4000-8000-0000000000e2', :'m6'::date, :'m3'::date + 14, 1000, 1000, 'ended'),
  -- OC: Q2, the renewal from the 16th of M-3.
  ('ea000000-0000-4000-8000-0000000000e3', :'owner_a', 'e8000000-0000-4000-8000-0000000000e2',
   'e9000000-0000-4000-8000-0000000000e2', :'m3'::date + 15, null, 1000, 1000, 'active'),
  -- OD: Q3, M-8 to the 10th of M-5.
  ('ea000000-0000-4000-8000-0000000000e4', :'owner_a', 'e8000000-0000-4000-8000-0000000000e3',
   'e9000000-0000-4000-8000-0000000000e1', :'m8'::date, :'m5'::date + 9, 1000, 1000, 'ended'),
  -- OI: Q3, from M-2's last day.
  ('ea000000-0000-4000-8000-0000000000e5', :'owner_a', 'e8000000-0000-4000-8000-0000000000e3',
   'e9000000-0000-4000-8000-0000000000e1', :'m1'::date - 1, null, 1000, 1000, 'active'),
  -- OE: Q5, M-9 to the 10th of M-2, ended early by Terminate.
  ('ea000000-0000-4000-8000-0000000000e6', :'owner_a', 'e8000000-0000-4000-8000-0000000000e5',
   'e9000000-0000-4000-8000-0000000000e2', :'m9'::date, :'m2'::date + 9, 1000, 1000, 'terminated'),
  -- OJ: Q6, M-11 to M-7's last day.
  ('ea000000-0000-4000-8000-0000000000e7', :'owner_a', 'e8000000-0000-4000-8000-0000000000e6',
   'e9000000-0000-4000-8000-0000000000e1', :'m11'::date, :'m6'::date - 1, 1000, 1000, 'expired'),
  -- OH: Q6, from the 20th of M-1.
  ('ea000000-0000-4000-8000-0000000000e8', :'owner_a', 'e8000000-0000-4000-8000-0000000000e6',
   'e9000000-0000-4000-8000-0000000000e2', :'m1'::date + 19, null, 1000, 1000, 'active'),
  -- OG: Q6, a draft from M-4.
  ('ea000000-0000-4000-8000-0000000000e9', :'owner_a', 'e8000000-0000-4000-8000-0000000000e6',
   'e9000000-0000-4000-8000-0000000000e2', :'m4'::date, null, 1000, 1000, 'draft'),
  -- OF: Q4, from M-11 (Q4 is soft-deleted below).
  ('ea000000-0000-4000-8000-0000000000ea', :'owner_a', 'e8000000-0000-4000-8000-0000000000e4',
   'e9000000-0000-4000-8000-0000000000e1', :'m11'::date, null, 1000, 1000, 'active');

-- The stored occupancy, set after the leases so no lease trigger decides it.
update public.units set status = 'occupied'
  where id in ('e8000000-0000-4000-8000-0000000000e1', 'e8000000-0000-4000-8000-0000000000e2');
update public.units set status = 'available'
  where id in ('e8000000-0000-4000-8000-0000000000e3', 'e8000000-0000-4000-8000-0000000000e5',
               'e8000000-0000-4000-8000-0000000000e6');
update public.units set status = 'inactive' where id = 'e8000000-0000-4000-8000-0000000000e4';

-- The helper, as its SECURITY DEFINER callers run it (as postgres), on the
-- last day of each of the 11 months before this one.
insert into replay_occupancy_trends values
  ('position_months_a', (select jsonb_agg(jsonb_build_object('months_ago', n, 'occupancy_rate', r.occupancy_rate) order by n)
     from generate_series(1, 11) n,
     lateral public.dashboard_lease_position(:'owner_a',
       (date_trunc('month', current_date) - ((n - 1) || ' months')::interval - interval '1 day')::date) r));

-- As owner A.
select set_config('replay.owner_b', :'owner_b', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

insert into replay_occupancy_trends values
  ('trends_a', public.get_occupancy_trends_optimized(:'owner_a'::uuid, 12, current_date));
-- coalesce: a body without the figure prints null for the assertion to name,
-- rather than failing the payload's NOT NULL.
insert into replay_occupancy_trends
select 'dashboard_tile_a', coalesce(d -> 'stats' -> 'units' -> 'occupancyRate', 'null'::jsonb)
from (select public.get_dashboard_data_v2(:'owner_a'::uuid, current_date) as d) x;
insert into replay_occupancy_trends
select 'dashboard_occupancy_a', coalesce(d -> 'time_series' -> 'occupancy_rate', 'null'::jsonb)
from (select public.get_dashboard_data_v2(:'owner_a'::uuid, current_date) as d) x;

-- The guard: owner A asking for owner B's months is refused.
do $$
declare
  v_refused boolean;
begin
  begin
    perform public.get_occupancy_trends_optimized(current_setting('replay.owner_b')::uuid, 12, current_date);
    v_refused := false;
  exception when others then
    v_refused := sqlerrm like 'Access denied%';
  end;
  insert into replay_occupancy_trends values ('guard_refuses_another_owner', to_jsonb(v_refused));
end
$$;

reset role;

insert into replay_occupancy_trends values ('today', to_jsonb(current_date));

select jsonb_object_agg(label, payload)::text from replay_occupancy_trends;

rollback;
