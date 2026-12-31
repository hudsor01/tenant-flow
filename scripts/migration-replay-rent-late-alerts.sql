-- Fixture for the migration-replay gate's late-rent alert assertion (phase
-- 66.5, ROLL-02; D-11, D-12, D-24, D-25).
--
-- LOCAL ONLY. Run by .github/workflows/migration-replay.yml after the test
-- cast is seeded (scripts/seed-test-users.ts), against the replayed EMPTY
-- database in the local container, never a linked or production project:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-rent-late-alerts.sql
--
-- The 66.5 migrations (named by the text after the version; each is renamed
-- to its production version after the apply):
--   _rent_ledger_late_rule.sql: public.rent_charge_is_late, the one late rule
--      the queue and the claim both call.
--   _rent_late_alerts.sql: public.rent_late_alerts, unit_display_label,
--      queue_rent_late_alerts and claim_rent_late_alerts, under test here.
--   _rent_roll.sql and _tenant_notices.sql: replayed with the chain; the rent
--      roll fixture (scripts/migration-replay-rent-roll.sql) drives the roll.
--   _rent_late_followups.sql: re-creates queue_rent_late_alerts, which leaves
--      out an alerted charge before its batch cap and says the rent "has not
--      been paid in full".
--   _rent_late_overflow_guard.sql: bounds leases.grace_period_days to 0..30,
--      refuses an infinite rent_charges.due_date, holds
--      leases.ledger_start_date to a four-digit year, and re-creates
--      rent_charge_is_late and queue_rent_late_alerts so neither adds the
--      grace to an owner's due date (and claim_rent_late_alerts, with a new
--      comment only).
--   _schedule_rent_late_alerts.sql: schedules queue-rent-late-alerts
--      (20 6 * * *) and send-rent-late-alerts-drain (45 6 * * *). A job that
--      fires during a run sees none of this fixture's rows (seeded in one
--      transaction it rolls back), and the drain invoker returns at once
--      (the replayed rent_late.drain_url is empty).
--
-- It seeds, as postgres, inside one transaction it rolls back (refs R1..R14,
-- RD and RX name the charges; the JSON carries refs, never uuids):
--   OWNER A, Elm Court: unit '4B' with L1 (active, grace 2, tenant Ada Lane),
--     unit 'Main House' with L2 (active, grace 0, tenant Bo Reyes), unit
--     'Loft' with LD (a DRAFT lease, grace 0).
--     L1: R1 rent 1000 due today - 4, late_on today - 2 (late from
--         today - 1), 400 of it paid:
--         ALERTS, with the full 1000 and "has not been paid in full".
--         R2 rent 1002 due today - 7, late_on today - 5: outside the
--            3-day window, no alert.
--         R3 late_fee 50 due today - 4: not a rent line, no alert (D-12).
--         R4 rent 1004 due today - 4, voided by a -1004 reversal: no alert.
--         R5 rent 1005 due today - 4, paid in full: no alert.
--         R6 rent 1006 due today - 2, late_on today, so late only from
--            tomorrow (grace 2): not yet late, no alert.
--     L2: R7 rent 900 due today - 1 (grace 0): ALERTS; paid in full after the
--         queue runs, so the claim must expire it, not mail it.
--     LD: RD rent 600 due today - 2: a draft lease, no alert.
--   OWNER B, Oak Row (subscription_status canceled after the seed): unit
--     'PH-A' with LB (active, grace NULL, tenant Cy Moss): R8 rent 800 due
--     today - 1: ALERTS in-app although the plan lapsed (D-25).
-- Then:
--   count1 := queue_rent_late_alerts(); count2 := queue_rent_late_alerts().
--   R7 paid in full. R9 (L2, rent 900 due today - 2, late, in the window)
--   gets an alert row inserted directly with created_at = now() - 4 days (a
--   stale backlog row); R12 (L1, rent 1000 due today - 6) gets one created
--   now whose late_on, today - 4, is outside the window.
--   claim_all := claim_rent_late_alerts(100): R7, R9 and R12 expire; R1 and
--   R8 are claimed.
--   R10 (L2, rent 900 due today - 3) and R11 (L1, rent 1000 due today - 5)
--   are added; queue_rent_late_alerts(L2) alerts R10 only (scoped), then
--   queue_rent_late_alerts() alerts R11 (global_after);
--   claim_scoped := claim_rent_late_alerts(100, R10) returns R10 alone and
--   leaves R11 pending.
--   As owner A (set local role authenticated plus request.jwt.claims): the
--   visible alert rows (total, and how many are not owner A's), and the
--   SQLSTATE of an INSERT into rent_late_alerts, of queue_rent_late_alerts()
--   and of claim_rent_late_alerts(100).
--   After the alerts and notifications lists are taken, one block, undone at
--   its end (overflow): LB takes grace 1 and owner B adds RX, a rent line due
--   5874897-12-31, the last day a date can hold;
--   owner A adds R14 (L2, rent 914 due today - 1, late and in the window).
--   The global queue must run and alert R14 alone (RX is not late). RX then
--   gets an alert row directly, and the global claim must run, expire RX's
--   row and claim R11 and R14. A queue window that adds the grace to RX's
--   due date raises 22008 in the queue, and a late rule that does raises it
--   in the claim (whose expiry check calls the rule on RX's row); either
--   stops that call for every owner. Then grace 30 on L2 is accepted and 31
--   refused with 23514
--   (leases_grace_period_days_check; the accepted 30 shows the lease's own
--   term lock, which also raises 23514, does not refuse the change). Last, a
--   rent line on L2 due -infinity is refused with 23514
--   (rent_charges_due_date_finite: get_rent_roll's days late cannot subtract
--   its late date), and L2's ledger_start_date is accepted at 9999-12-31 and
--   refused at 294277-01-01 with 23514 (leases_ledger_start_date_check:
--   get_rent_roll truncates the earliest start to its month as a
--   timestamptz, whose range ends before 294277). Each call is caught and
--   its SQLSTATE kept; the block rolls itself back, so only its outcome
--   reaches the output.
--   After every key above is printed (so none of them sees it): 10000 more
--   rent charges on L1, due today - 4 and unpaid, with ids 00000000-...-1 to
--   -10000 (below every f5... id), each given an alert row directly, then R13
--   (L1, rent 1013 due today - 4, unpaid). One global queue run must return
--   1 and alert R13: 10000 is the queue's batch cap, so a queue that leaves
--   alerted charges to ON CONFLICT spends the whole batch on them (batch).
--   Each of owner A's calls runs in a block that undoes it, so a write the
--   function wrongly allows leaves nothing behind for the checks after it.
--   The excluded charges carry amounts of their own (1002..1006), so an alert
--   for one never reads like R1's.
--   unit_display_label for fixed inputs, which the assertion's expectation
--   holds and the test checks against formatUnitName
--   (src/lib/formatters/unit-label.ts); the no-break-space input is written
--   as the escape e'\u00a04B' so this file stays ASCII.
--
-- WHY EVERY DAY IS RELATIVE. The queue and the claim read the UTC
-- current_date (D-24, D-30), the same clock this file reads in the replay
-- container, and both only look 1 to 3 days back. Every due date below but
-- RX's is current_date minus a fixed number of days; RX's, the last day a
-- date can hold, is the only absolute date stored, and no outcome counts
-- days from it. The overflow block also writes -infinity, 9999-12-31 and
-- 294277-01-01, each refused or undone at once. The fixture prints `today`
-- so the assertion can build the notification text ("due Dec 10, 2026") and
-- compare each late_on as an offset.
--
-- It prints ONE line of JSON:
--   { "today", "counts", "alerts", "notifications", "claim_all",
--     "claim_scoped", "expired", "scoped_alerted", "labels",
--     "owner_a_visible", "owner_a_insert_error", "owner_a_queue_error",
--     "owner_a_claim_error", "overflow", "batch" }
-- scripts/migration-replay-assertions.ts (assertRentLateAlerts,
-- EXPECTED_RENT_LATE_ALERTS) holds the expected outcome; keep the two in
-- step.

\set ON_ERROR_STOP on
\set QUIET on

begin;

-- An ended plan becomes 'free' for an owner this small (the Free plan's
-- move_ended_plan_to_free trigger). The cases below need one that stays ended,
-- as a larger owner's does, so the trigger is off in this transaction.
alter table public.users disable trigger move_ended_plan_to_free;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

create temp table replay_rent_late (label text primary key, payload jsonb not null)
  on commit drop;
grant insert, select on replay_rent_late to authenticated;

-- Ref -> id for every lease and charge, so the output names refs.
create temp table replay_rent_late_refs (ref text primary key, id uuid not null unique)
  on commit drop;

-- Notifications that exist before the queue runs (a lease insert may write
-- one); only those created after this are printed.
create temp table replay_rent_late_before (id uuid primary key)
  on commit drop;

-- Plan limits: the seeded owners have no plan; Max allows the units below.
-- Owner B lapses after the seed, as an owner whose plan ended would.
update public.users set subscription_plan = 'max' where id in (:'owner_a', :'owner_b');

insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
values
  ('f1000000-0000-4000-8000-0000000000a1', :'owner_a', 'Elm Court', '1 Alert St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
  ('f1000000-0000-4000-8000-0000000000b1', :'owner_b', 'Oak Row',   '2 Alert St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('f2000000-0000-4000-8000-000000000001', :'owner_a', 'f1000000-0000-4000-8000-0000000000a1', '4B', 1000),
  ('f2000000-0000-4000-8000-000000000002', :'owner_a', 'f1000000-0000-4000-8000-0000000000a1', 'Main House', 900),
  ('f2000000-0000-4000-8000-000000000003', :'owner_a', 'f1000000-0000-4000-8000-0000000000a1', 'Loft', 600),
  ('f2000000-0000-4000-8000-0000000000b1', :'owner_b', 'f1000000-0000-4000-8000-0000000000b1', 'PH-A', 800);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('f3000000-0000-4000-8000-000000000001', :'owner_a', 'Ada', 'Lane'),
  ('f3000000-0000-4000-8000-000000000002', :'owner_a', 'Bo',  'Reyes'),
  ('f3000000-0000-4000-8000-000000000003', :'owner_a', 'Di',  'Park'),
  ('f3000000-0000-4000-8000-0000000000b1', :'owner_b', 'Cy',  'Moss');

insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                           rent_amount, security_deposit, grace_period_days, lease_status, ledger_start_date)
values
  ('f4000000-0000-4000-8000-000000000001', :'owner_a', 'f2000000-0000-4000-8000-000000000001',
   'f3000000-0000-4000-8000-000000000001', current_date - 90, null, 1000, 1000, 2, 'active', current_date - 60),
  ('f4000000-0000-4000-8000-000000000002', :'owner_a', 'f2000000-0000-4000-8000-000000000002',
   'f3000000-0000-4000-8000-000000000002', current_date - 90, null, 900, 900, 0, 'active', current_date - 60),
  ('f4000000-0000-4000-8000-000000000003', :'owner_a', 'f2000000-0000-4000-8000-000000000003',
   'f3000000-0000-4000-8000-000000000003', current_date - 90, null, 600, 600, 0, 'draft', current_date - 60),
  ('f4000000-0000-4000-8000-0000000000b1', :'owner_b', 'f2000000-0000-4000-8000-0000000000b1',
   'f3000000-0000-4000-8000-0000000000b1', current_date - 90, null, 800, 800, null, 'active', current_date - 60);

insert into replay_rent_late_refs values
  ('L1', 'f4000000-0000-4000-8000-000000000001'),
  ('L2', 'f4000000-0000-4000-8000-000000000002'),
  ('LD', 'f4000000-0000-4000-8000-000000000003'),
  ('LB', 'f4000000-0000-4000-8000-0000000000b1'),
  ('R1', 'f5000000-0000-4000-8000-000000000001'),
  ('R2', 'f5000000-0000-4000-8000-000000000002'),
  ('R3', 'f5000000-0000-4000-8000-000000000003'),
  ('R4', 'f5000000-0000-4000-8000-000000000004'),
  ('R4-reversal', 'f5000000-0000-4000-8000-000000000044'),
  ('R5', 'f5000000-0000-4000-8000-000000000005'),
  ('R6', 'f5000000-0000-4000-8000-000000000006'),
  ('R7', 'f5000000-0000-4000-8000-000000000007'),
  ('R8', 'f5000000-0000-4000-8000-000000000008'),
  ('R9', 'f5000000-0000-4000-8000-000000000009'),
  ('R10', 'f5000000-0000-4000-8000-000000000010'),
  ('R11', 'f5000000-0000-4000-8000-000000000011'),
  ('R12', 'f5000000-0000-4000-8000-000000000012'),
  ('R13', 'f5000000-0000-4000-8000-000000000013'),
  ('R14', 'f5000000-0000-4000-8000-000000000014'),
  ('RD', 'f5000000-0000-4000-8000-0000000000d1'),
  ('RX', 'f5000000-0000-4000-8000-0000000000e1');

-- The ledger, inserted directly as postgres (rent_charges_no_mutate blocks
-- only UPDATE and DELETE). period_start is null on every line: several rent
-- lines share a lease, and the generator's unique index is per period.
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  ('f5000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1000, null, current_date - 4, 'Rent R1', null),
  ('f5000000-0000-4000-8000-000000000002', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1002, null, current_date - 7, 'Rent R2', null),
  ('f5000000-0000-4000-8000-000000000003', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'late_fee', 50, null, current_date - 4, 'Late fee R3', null),
  ('f5000000-0000-4000-8000-000000000004', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1004, null, current_date - 4, 'Rent R4', null),
  ('f5000000-0000-4000-8000-000000000044', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', -1004, null, current_date - 4, 'Reversal of R4', 'f5000000-0000-4000-8000-000000000004'),
  ('f5000000-0000-4000-8000-000000000005', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1005, null, current_date - 4, 'Rent R5', null),
  ('f5000000-0000-4000-8000-000000000006', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1006, null, current_date - 2, 'Rent R6', null),
  ('f5000000-0000-4000-8000-000000000007', 'f4000000-0000-4000-8000-000000000002', :'owner_a',
   'rent', 900, null, current_date - 1, 'Rent R7', null),
  ('f5000000-0000-4000-8000-0000000000d1', 'f4000000-0000-4000-8000-000000000003', :'owner_a',
   'rent', 600, null, current_date - 2, 'Rent RD', null),
  ('f5000000-0000-4000-8000-000000000008', 'f4000000-0000-4000-8000-0000000000b1', :'owner_b',
   'rent', 800, null, current_date - 1, 'Rent R8', null);

insert into public.rent_receipts (lease_id, charge_id, owner_user_id, amount, method, received_date, description)
values
  ('f4000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000005', :'owner_a',
   1005, 'check', current_date - 4, 'R5 paid in full'),
  ('f4000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001', :'owner_a',
   400, 'check', current_date - 3, 'R1 part paid');

update public.users set subscription_status = 'canceled' where id = :'owner_b';

insert into replay_rent_late_before select id from public.notifications;

-- Run 1 alerts R1, R7 and R8; run 2 finds every one of them alerted.
insert into replay_rent_late values
  ('count1', to_jsonb(public.queue_rent_late_alerts()));
insert into replay_rent_late values
  ('count2', to_jsonb(public.queue_rent_late_alerts()));

-- R7 is paid after its alert was queued.
insert into public.rent_receipts (lease_id, charge_id, owner_user_id, amount, method, received_date, description)
values
  ('f4000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000007', :'owner_a',
   900, 'zelle', current_date, 'R7 paid after the alert');

-- R9 and R12: late rent charges whose alert rows the email flag would find
-- waiting (inserted directly, never notified).
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  ('f5000000-0000-4000-8000-000000000009', 'f4000000-0000-4000-8000-000000000002', :'owner_a',
   'rent', 900, null, current_date - 2, 'Rent R9', null),
  ('f5000000-0000-4000-8000-000000000012', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1000, null, current_date - 6, 'Rent R12', null);

insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on, created_at)
values
  ('f5000000-0000-4000-8000-000000000009', 'f4000000-0000-4000-8000-000000000002', :'owner_a',
   current_date - 2, now() - interval '4 days'),
  ('f5000000-0000-4000-8000-000000000012', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   current_date - 4, now());

insert into replay_rent_late
select 'claim_all', coalesce(jsonb_agg(jsonb_build_object(
         'ref', r.ref,
         'attempt_count', c.attempt_count,
         'late_on_offset', c.late_on - current_date,
         'subscription_status', c.subscription_status,
         'tenant_name', c.tenant_name,
         'property_name', c.property_name,
         'unit_label', c.unit_label,
         'amount', c.amount,
         'due_offset', c.due_date - current_date,
         'grace_days', c.grace_days,
         'owner', case c.owner_user_id when :'owner_a'::uuid then 'a' when :'owner_b'::uuid then 'b' else 'other' end
       ) order by r.ref), '[]'::jsonb)
  from public.claim_rent_late_alerts(100) c
  left join replay_rent_late_refs r on r.id = c.charge_id;

insert into replay_rent_late
select 'expired', coalesce(jsonb_agg(coalesce(r.ref, a.charge_id::text) order by r.ref), '[]'::jsonb)
  from public.rent_late_alerts a
  left join replay_rent_late_refs r on r.id = a.charge_id
 where a.delivery_status = 'expired';

-- R10 on L2 and R11 on L1, both late within the window.
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  ('f5000000-0000-4000-8000-000000000010', 'f4000000-0000-4000-8000-000000000002', :'owner_a',
   'rent', 900, null, current_date - 3, 'Rent R10', null),
  ('f5000000-0000-4000-8000-000000000011', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1000, null, current_date - 5, 'Rent R11', null);

insert into replay_rent_late values
  ('scoped', to_jsonb(public.queue_rent_late_alerts('f4000000-0000-4000-8000-000000000002')));

insert into replay_rent_late
select 'scoped_alerted', coalesce(jsonb_agg(r.ref order by r.ref), '[]'::jsonb)
  from public.rent_late_alerts a
  join replay_rent_late_refs r on r.id = a.charge_id
 where r.ref in ('R10', 'R11');

insert into replay_rent_late values
  ('global_after', to_jsonb(public.queue_rent_late_alerts()));

insert into replay_rent_late
select 'claim_scoped', coalesce(jsonb_agg(coalesce(r.ref, c.charge_id::text) order by r.ref), '[]'::jsonb)
  from public.claim_rent_late_alerts(100, 'f5000000-0000-4000-8000-000000000010') c
  left join replay_rent_late_refs r on r.id = c.charge_id;

-- As owner A.
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

insert into replay_rent_late
select 'owner_a_visible', jsonb_build_object(
         'total', count(*),
         'foreign', count(*) filter (where a.owner_user_id <> (select auth.uid())))
  from public.rent_late_alerts a;

-- Each call is undone whatever it does: a refusal is caught, and a call that
-- succeeds raises P0099 to roll its own block back.
do $$
declare
  v_state text;
begin
  begin
    insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on)
    values ('f5000000-0000-4000-8000-000000000006', 'f4000000-0000-4000-8000-000000000001',
            (select auth.uid()), current_date);
    raise exception 'undo' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then v_state := 'none';
    when others then v_state := sqlstate;
  end;
  insert into replay_rent_late values ('owner_a_insert_error', to_jsonb(v_state));

  begin
    perform public.queue_rent_late_alerts();
    raise exception 'undo' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then v_state := 'none';
    when others then v_state := sqlstate;
  end;
  insert into replay_rent_late values ('owner_a_queue_error', to_jsonb(v_state));

  begin
    perform public.claim_rent_late_alerts(100);
    raise exception 'undo' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then v_state := 'none';
    when others then v_state := sqlstate;
  end;
  insert into replay_rent_late values ('owner_a_claim_error', to_jsonb(v_state));
end
$$;

reset role;

insert into replay_rent_late
select 'labels', jsonb_agg(jsonb_build_object('input', x.input, 'label', public.unit_display_label(x.input)) order by x.ord)
  from (values
          (1, '4B'),
          (2, 'Main House'),
          (3, '   '),
          (4, 'PH-A'),
          (5, 'b2'),
          (6, 'Loft'),
          (7, '#12'),
          (8, e'\u00a04B'),
          (9, null)
       ) as x(ord, input);

insert into replay_rent_late
select 'alerts', coalesce(jsonb_object_agg(coalesce(r.ref, a.charge_id::text), jsonb_build_object(
         'lease', lr.ref,
         'owner', case a.owner_user_id when :'owner_a'::uuid then 'a' when :'owner_b'::uuid then 'b' else 'other' end,
         'late_on_offset', a.late_on - current_date,
         'delivery_status', a.delivery_status,
         'attempt_count', a.attempt_count,
         'notified_at_set', a.notified_at is not null)), '{}'::jsonb)
  from public.rent_late_alerts a
  left join replay_rent_late_refs r on r.id = a.charge_id
  left join replay_rent_late_refs lr on lr.id = a.lease_id;

insert into replay_rent_late
select 'notifications', coalesce(jsonb_agg(jsonb_build_object(
         'owner', case n.user_id when :'owner_a'::uuid then 'a' when :'owner_b'::uuid then 'b' else 'other' end,
         'type', n.notification_type,
         'title', n.title,
         'message', n.message,
         'entity_type', n.entity_type,
         'lease', coalesce(lr.ref, n.entity_id::text),
         'action_url', n.action_url
       ) order by lr.ref, n.message), '[]'::jsonb)
  from public.notifications n
  left join replay_rent_late_refs lr on lr.id = n.entity_id
 where n.id not in (select b.id from replay_rent_late_before b);

-- The overflow guard (_rent_late_overflow_guard). Everything the block writes
-- is undone by its closing P0099; only the outcome, held in variables (which
-- a rollback does not touch), is recorded after it. A call that fails is
-- caught and its SQLSTATE kept, so the defect is named, not the fixture.
do $$
declare
  v_queue_error text := 'none';
  v_queue_count integer;
  v_alerted jsonb;
  v_claim_error text := 'none';
  v_claimed jsonb := '[]'::jsonb;
  v_rx_alert text;
  v_grace_30 text;
  v_grace_31 text;
  v_due_infinite text;
  v_ledger_9999 text;
  v_ledger_294277 text;
begin
  begin
    -- LB (owner B's) takes grace 1; RX on it is due on the last day a date
    -- can hold, R14 on L2 (owner A's, grace 0) is late and in the window.
    update public.leases set grace_period_days = 1
     where id = 'f4000000-0000-4000-8000-0000000000b1';
    insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
    select v.id, l.id, l.owner_user_id, 'rent', v.amount, null, v.due_date, v.description, null
      from (values
              ('f5000000-0000-4000-8000-0000000000e1'::uuid, 'f4000000-0000-4000-8000-0000000000b1'::uuid,
               1::numeric, date '5874897-12-31', 'Rent RX'),
              ('f5000000-0000-4000-8000-000000000014'::uuid, 'f4000000-0000-4000-8000-000000000002'::uuid,
               914::numeric, current_date - 1, 'Rent R14')
           ) as v(id, lease_id, amount, due_date, description)
      join public.leases l on l.id = v.lease_id;

    begin
      v_queue_count := public.queue_rent_late_alerts();
    exception when others then
      v_queue_error := sqlstate;
    end;

    select coalesce(jsonb_agg(r.ref order by r.ref), '[]'::jsonb) into v_alerted
      from public.rent_late_alerts a
      join replay_rent_late_refs r on r.id = a.charge_id
     where r.ref in ('R14', 'RX');

    -- An alert row on RX, inserted directly as R9's and R12's are, puts RX in
    -- the claim's expiry check.
    insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on)
    select c.id, c.lease_id, c.owner_user_id, current_date - 1
      from public.rent_charges c
     where c.id = 'f5000000-0000-4000-8000-0000000000e1';

    begin
      select coalesce(jsonb_agg(coalesce(r.ref, c.charge_id::text) order by r.ref), '[]'::jsonb) into v_claimed
        from public.claim_rent_late_alerts(100) c
        left join replay_rent_late_refs r on r.id = c.charge_id;
    exception when others then
      v_claim_error := sqlstate;
    end;

    select a.delivery_status into v_rx_alert
      from public.rent_late_alerts a
     where a.charge_id = 'f5000000-0000-4000-8000-0000000000e1';

    begin
      update public.leases set grace_period_days = 30
       where id = 'f4000000-0000-4000-8000-000000000002';
      raise exception 'undo' using errcode = 'P0099';
    exception
      when sqlstate 'P0099' then v_grace_30 := 'none';
      when others then v_grace_30 := sqlstate;
    end;

    begin
      update public.leases set grace_period_days = 31
       where id = 'f4000000-0000-4000-8000-000000000002';
      raise exception 'undo' using errcode = 'P0099';
    exception
      when sqlstate 'P0099' then v_grace_31 := 'none';
      when others then v_grace_31 := sqlstate;
    end;

    -- A rent line due -infinity on L2, as an owner may post one: late by the
    -- rule, its late date in get_rent_roll would stay -infinity.
    begin
      insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
      select 'f5000000-0000-4000-8000-0000000000e2', l.id, l.owner_user_id, 'rent', 914, null, '-infinity'::date, 'Rent due -infinity', null
        from public.leases l
       where l.id = 'f4000000-0000-4000-8000-000000000002';
      raise exception 'undo' using errcode = 'P0099';
    exception
      when sqlstate 'P0099' then v_due_infinite := 'none';
      when others then v_due_infinite := sqlstate;
    end;

    begin
      update public.leases set ledger_start_date = date '9999-12-31'
       where id = 'f4000000-0000-4000-8000-000000000002';
      raise exception 'undo' using errcode = 'P0099';
    exception
      when sqlstate 'P0099' then v_ledger_9999 := 'none';
      when others then v_ledger_9999 := sqlstate;
    end;

    begin
      update public.leases set ledger_start_date = date '294277-01-01'
       where id = 'f4000000-0000-4000-8000-000000000002';
      raise exception 'undo' using errcode = 'P0099';
    exception
      when sqlstate 'P0099' then v_ledger_294277 := 'none';
      when others then v_ledger_294277 := sqlstate;
    end;

    raise exception 'undo' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then null;
  end;

  insert into replay_rent_late values ('overflow', jsonb_build_object(
    'queue_error', v_queue_error,
    'queue_count', v_queue_count,
    'alerted', v_alerted,
    'claim_error', v_claim_error,
    'claimed', v_claimed,
    'rx_alert', v_rx_alert,
    'grace_30_error', v_grace_30,
    'grace_31_error', v_grace_31,
    'due_infinite_error', v_due_infinite,
    'ledger_start_9999_error', v_ledger_9999,
    'ledger_start_294277_error', v_ledger_294277));
end
$$;

-- The batch: 10000 alerted late charges below R13's id, then R13. Inserted
-- as postgres, after every printed list above was taken.
insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'f4000000-0000-4000-8000-000000000001', :'owner_a',
       'rent', 1000, null, current_date - 4, 'Batch filler', null
  from generate_series(1, 10000) as n;

insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on)
select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'f4000000-0000-4000-8000-000000000001', :'owner_a',
       current_date - 2
  from generate_series(1, 10000) as n;

insert into public.rent_charges (id, lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id)
values
  ('f5000000-0000-4000-8000-000000000013', 'f4000000-0000-4000-8000-000000000001', :'owner_a',
   'rent', 1013, null, current_date - 4, 'Rent R13', null);

insert into replay_rent_late values
  ('batch_count', to_jsonb(public.queue_rent_late_alerts()));

insert into replay_rent_late
select 'batch_r13_alerted', to_jsonb(exists (
         select 1
           from public.rent_late_alerts a
           join replay_rent_late_refs r on r.id = a.charge_id
          where r.ref = 'R13'));

insert into replay_rent_late values ('today', to_jsonb(current_date));

select jsonb_build_object(
         'today', (select p.payload from replay_rent_late p where p.label = 'today'),
         'counts', jsonb_build_object(
           'count1', (select p.payload from replay_rent_late p where p.label = 'count1'),
           'count2', (select p.payload from replay_rent_late p where p.label = 'count2'),
           'scoped', (select p.payload from replay_rent_late p where p.label = 'scoped'),
           'global_after', (select p.payload from replay_rent_late p where p.label = 'global_after')),
         'alerts', (select p.payload from replay_rent_late p where p.label = 'alerts'),
         'notifications', (select p.payload from replay_rent_late p where p.label = 'notifications'),
         'claim_all', (select p.payload from replay_rent_late p where p.label = 'claim_all'),
         'claim_scoped', (select p.payload from replay_rent_late p where p.label = 'claim_scoped'),
         'expired', (select p.payload from replay_rent_late p where p.label = 'expired'),
         'scoped_alerted', (select p.payload from replay_rent_late p where p.label = 'scoped_alerted'),
         'labels', (select p.payload from replay_rent_late p where p.label = 'labels'),
         'owner_a_visible', (select p.payload from replay_rent_late p where p.label = 'owner_a_visible'),
         'owner_a_insert_error', (select p.payload from replay_rent_late p where p.label = 'owner_a_insert_error'),
         'owner_a_queue_error', (select p.payload from replay_rent_late p where p.label = 'owner_a_queue_error'),
         'owner_a_claim_error', (select p.payload from replay_rent_late p where p.label = 'owner_a_claim_error'),
         'overflow', (select p.payload from replay_rent_late p where p.label = 'overflow'),
         'batch', jsonb_build_object(
           'count', (select p.payload from replay_rent_late p where p.label = 'batch_count'),
           'r13_alerted', (select p.payload from replay_rent_late p where p.label = 'batch_r13_alerted')))::text;

rollback;
