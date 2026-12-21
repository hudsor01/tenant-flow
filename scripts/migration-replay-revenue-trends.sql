-- Fixture for the migration-replay gate's revenue-trends assertion (fix list
-- P0-3, *_revenue_trends_calendar_months.sql).
--
-- LOCAL ONLY. Run by .github/workflows/migration-replay.yml after the test
-- cast is seeded (scripts/seed-test-users.ts), against the replayed EMPTY
-- database in the local container, never a linked or production project:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-revenue-trends.sql
--
-- get_revenue_trends_optimized used rolling windows that start on today's day
-- of the month, each labelled with the month it starts in, so from the 2nd
-- of a month a lease starting on a month's 1st counted in the month before.
-- _revenue_trends_calendar_months makes its months calendar months and each
-- month's revenue dashboard_lease_position's scheduled_rent on the month's
-- last day (on today for this month), the rule of get_dashboard_data_v2's
-- monthly_revenue_6mo.
--
-- It seeds, as postgres, inside one transaction it rolls back, owner A's
-- Trend Court, units R1..R6, with days relative to M0 (the 1st of
-- current_date's month) and M-n (the 1st of the month n months back):
--   LA  R1 active      M0 ..               1000  (starts on this month's 1st)
--   LB  R2 active      M0 + 1 month ..      700  (starts next month)
--   LG  R2 draft       M-2 ..               999  (a draft never ran)
--   LC  R3 ended       M-6 .. M-3 + 14      800  (ends on the 15th of M-3)
--   LD  R3 active      M-3 + 15 ..          850  (the renewal, from the 16th)
--   LE  R5 terminated  M-8 .. M-2 + 9       600  (ended early on the 10th)
--   LF  R4 active      M-11 ..                7  (R4 is soft-deleted after
--                                                 the leases exist)
--   LH  R6 active      M0's last day ..     333  (this month counts it only
--                                                 on its last day: today)
-- and rent receipts, each on a rent charge of its lease: LC 500.00 on M-4
-- and 300.00 on M-4's last day, LD 850.00 on M-1's last day, LA 1000.00 on
-- M0. Then, as owner A (set local role authenticated plus
-- request.jwt.claims), it calls get_revenue_trends_optimized(owner A, 12,
-- current_date) and get_dashboard_data_v2(owner A, current_date), and, in a
-- block that catches the error, get_revenue_trends_optimized for owner B.
-- The months and the receipts' days move with the calendar, so the fixture
-- prints current_date as `today` and the assertion models every row from it.
--
-- It prints ONE line of JSON:
--   { "today", "trends_a", "dashboard_6mo_a", "guard_refuses_another_owner" }
-- scripts/migration-replay-assertions.ts (assertRevenueTrends,
-- expectedRevenueTrends) holds the expected rows; keep the two in step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

select date_trunc('month', current_date)::date as m0,
       (date_trunc('month', current_date) + interval '1 month')::date as mn,
       (date_trunc('month', current_date) - interval '1 month')::date as m1,
       (date_trunc('month', current_date) - interval '2 months')::date as m2,
       (date_trunc('month', current_date) - interval '3 months')::date as m3,
       (date_trunc('month', current_date) - interval '4 months')::date as m4,
       (date_trunc('month', current_date) - interval '6 months')::date as m6,
       (date_trunc('month', current_date) - interval '8 months')::date as m8,
       (date_trunc('month', current_date) - interval '11 months')::date as m11
\gset

create temp table replay_revenue_trends (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_revenue_trends to authenticated;

-- The seeded owners have no plan, which caps the units below
-- (get_user_plan_limits). Rolled back with the rest.
update public.users set subscription_plan = 'max' where id = :'owner_a';

insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values ('e1000000-0000-4000-8000-0000000000f1', :'owner_a', 'Trend Court', '1 Month St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('e2000000-0000-4000-8000-0000000000f1', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R1', 1000),
  ('e2000000-0000-4000-8000-0000000000f2', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R2', 700),
  ('e2000000-0000-4000-8000-0000000000f3', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R3', 850),
  ('e2000000-0000-4000-8000-0000000000f4', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R4', 7),
  ('e2000000-0000-4000-8000-0000000000f5', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R5', 600),
  ('e2000000-0000-4000-8000-0000000000f6', :'owner_a', 'e1000000-0000-4000-8000-0000000000f1', 'R6', 333);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('e3000000-0000-4000-8000-0000000000f1', :'owner_a', 'Al', 'Trend'),
  ('e3000000-0000-4000-8000-0000000000f2', :'owner_a', 'Bea', 'Trend'),
  ('e3000000-0000-4000-8000-0000000000f3', :'owner_a', 'Cal', 'Trend');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, lease_status)
values
  -- LA: R1, from this month's 1st.
  ('e4000000-0000-4000-8000-0000000000f1', :'owner_a', 'e2000000-0000-4000-8000-0000000000f1',
   'e3000000-0000-4000-8000-0000000000f1', :'m0'::date, null, 1000, 1000, 'active'),
  -- LB: R2, from next month's 1st.
  ('e4000000-0000-4000-8000-0000000000f2', :'owner_a', 'e2000000-0000-4000-8000-0000000000f2',
   'e3000000-0000-4000-8000-0000000000f2', :'mn'::date, null, 700, 700, 'active'),
  -- LG: R2, a draft from M-2.
  ('e4000000-0000-4000-8000-0000000000f7', :'owner_a', 'e2000000-0000-4000-8000-0000000000f2',
   'e3000000-0000-4000-8000-0000000000f2', :'m2'::date, null, 999, 999, 'draft'),
  -- LC: R3, M-6 to the 15th of M-3.
  ('e4000000-0000-4000-8000-0000000000f3', :'owner_a', 'e2000000-0000-4000-8000-0000000000f3',
   'e3000000-0000-4000-8000-0000000000f3', :'m6'::date, :'m3'::date + 14, 800, 800, 'ended'),
  -- LD: R3, the renewal from the 16th of M-3.
  ('e4000000-0000-4000-8000-0000000000f4', :'owner_a', 'e2000000-0000-4000-8000-0000000000f3',
   'e3000000-0000-4000-8000-0000000000f3', :'m3'::date + 15, null, 850, 850, 'active'),
  -- LE: R5, M-8 to the 10th of M-2, ended early by Terminate.
  ('e4000000-0000-4000-8000-0000000000f5', :'owner_a', 'e2000000-0000-4000-8000-0000000000f5',
   'e3000000-0000-4000-8000-0000000000f1', :'m8'::date, :'m2'::date + 9, 600, 600, 'terminated'),
  -- LF: R4, from M-11 (R4 is soft-deleted below).
  ('e4000000-0000-4000-8000-0000000000f6', :'owner_a', 'e2000000-0000-4000-8000-0000000000f4',
   'e3000000-0000-4000-8000-0000000000f2', :'m11'::date, null, 7, 7, 'active'),
  -- LH: R6, from this month's last day.
  ('e4000000-0000-4000-8000-0000000000f8', :'owner_a', 'e2000000-0000-4000-8000-0000000000f6',
   'e3000000-0000-4000-8000-0000000000f3', :'mn'::date - 1, null, 333, 333, 'active');

update public.units set status = 'inactive' where id = 'e2000000-0000-4000-8000-0000000000f4';

-- The receipts, each on a rent charge of its lease (inserted directly as
-- postgres; rent_charges_no_mutate blocks only UPDATE and DELETE).
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description)
values
  ('e5000000-0000-4000-8000-0000000000f3', 'e4000000-0000-4000-8000-0000000000f3', :'owner_a',
   'rent', 800, :'m4'::date, :'m4'::date, 'Rent'),
  ('e5000000-0000-4000-8000-0000000000f4', 'e4000000-0000-4000-8000-0000000000f4', :'owner_a',
   'rent', 850, :'m1'::date, :'m1'::date, 'Rent'),
  ('e5000000-0000-4000-8000-0000000000f1', 'e4000000-0000-4000-8000-0000000000f1', :'owner_a',
   'rent', 1000, :'m0'::date, :'m0'::date, 'Rent');

insert into public.rent_receipts (lease_id, charge_id, owner_user_id, amount, method, received_date, description)
values
  ('e4000000-0000-4000-8000-0000000000f3', 'e5000000-0000-4000-8000-0000000000f3', :'owner_a',
   500, 'check', :'m4'::date, 'First day of M-4'),
  ('e4000000-0000-4000-8000-0000000000f3', 'e5000000-0000-4000-8000-0000000000f3', :'owner_a',
   300, 'check', :'m3'::date - 1, 'Last day of M-4'),
  ('e4000000-0000-4000-8000-0000000000f4', 'e5000000-0000-4000-8000-0000000000f4', :'owner_a',
   850, 'zelle', :'m0'::date - 1, 'Last day of M-1'),
  ('e4000000-0000-4000-8000-0000000000f1', 'e5000000-0000-4000-8000-0000000000f1', :'owner_a',
   1000, 'check', :'m0'::date, 'First day of M0');

-- As owner A.
select set_config('replay.owner_b', :'owner_b', true) as ignored \gset
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

insert into replay_revenue_trends values
  ('trends_a', public.get_revenue_trends_optimized(:'owner_a'::uuid, 12, current_date)),
  -- coalesce: a body without the series prints null for the assertion to
  -- name, rather than failing the payload's NOT NULL.
  ('dashboard_6mo_a', coalesce(public.get_dashboard_data_v2(:'owner_a'::uuid, current_date) -> 'time_series' -> 'monthly_revenue_6mo', 'null'::jsonb));

-- The guard: owner A asking for owner B's months is refused.
do $$
declare
  v_refused boolean;
begin
  begin
    perform public.get_revenue_trends_optimized(current_setting('replay.owner_b')::uuid, 12, current_date);
    v_refused := false;
  exception when others then
    v_refused := sqlerrm like 'Access denied%';
  end;
  insert into replay_revenue_trends values ('guard_refuses_another_owner', to_jsonb(v_refused));
end
$$;

reset role;

insert into replay_revenue_trends values ('today', to_jsonb(current_date));

select jsonb_object_agg(label, payload)::text from replay_revenue_trends;

rollback;
