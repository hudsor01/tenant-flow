-- Fixture for the migration-replay gate's expenses assertion (phase 66.4).
--
-- Run by .github/workflows/migration-replay.yml after the test cast is seeded,
-- against the replayed EMPTY database only:
--
--   docker exec -i supabase_db_tenant-flow psql -U postgres -X -q -t -A \
--     -v ON_ERROR_STOP=1 < scripts/migration-replay-expenses.sql
--
-- The expense migrations (found by suffix; each is renamed to its production
-- version after the apply):
--   M1 _expenses_any_property_cost.sql: expenses.owner_user_id, property_id,
--      unit_id, category, recurrence_id; the BEFORE trigger
--      expenses_derive_and_check (derives owner, property, unit and category
--      `repairs` from a maintenance request, refuses cross-owner links);
--      propagate_maintenance_unit_to_expenses (a moved request moves its
--      costs); owner_user_id policies; amount > 0 and the 15-slug category
--      CHECK.
--   M2 _expense_recurrences.sql: expense_recurrences, the owner RPC
--      create_expense_recurrence (catch-up to the owner's day, 12-month cap),
--      the service_role generator generate_recurring_expenses, the clamp
--      expense_occurrence_date and the two guard triggers.
--   M3 _expense_receipts.sql: the expense branch of the tenant-documents
--      storage policies, cleanup_orphan_documents and storage_object_owner.
--   M4 _expense_readers.sql: the five readers on expenses directly.
--   M5 _expense_rule_safety.sql: one failing rule no longer stops the
--      generator's run (it is skipped and logged), a moved unit moves its
--      expenses and rules, an ended rule cannot be extended, and soft
--      deleting a property stops its rules.
--   M6 _expense_lifecycle_safety.sql: soft or hard deleting a unit stops its
--      rules, the generator skips a rule on a soft-deleted unit, an active
--      rule cannot name one, and a default document category cannot be
--      deleted, unmarked or renamed.
--   M7 _expense_invariants.sql: a rule's last date cannot fall before an
--      entry it added, an entry keeps the property and unit it was added at
--      (moving only with its unit, clearing its unit only when the unit is
--      deleted), an entry takes no maintenance request, and only the
--      recurring expense itself links an entry to it.
--   M8 _expense_entry_date_guard.sql: an entry of a live rule cannot move
--      onto its rule's next due date or later, the slots the generator still
--      fills; no entry moves after its rule's last date, whatever the rule's
--      state; and a rule's last date cannot fall before an entry's date
--      either (an entry the owner moved, a soft-deleted one included).
--   M9 _expense_recurrence_bounds.sql: the two date limits move into
--      helpers the triggers call (expense_recurrence_running,
--      expense_recurrence_latest_entry_date), and the owner RPC
--      get_expense_recurrence_bounds returns them for one rule.
--   M10 _expense_refusal_hints.sql: each date refusal carries a HINT token
--      the forms read.
--   M11 _storage_cleanup_queue.sql: deleting a documents or a
--      maintenance_request_photos row queues its file in
--      storage_object_deletions, deleting a maintenance request or an
--      expense drops its documents rows in the same transaction, and the
--      storage-cleanup claim, settle and cron invoker.
--   M13 _storage_cleanup_attempt_cap.sql: the invoker sends nothing for a
--      queue of parked rows, and the claim's sweep reads each live-path set
--      once (its claim-time cap and final_attempt are M14's to replace).
--   M14 _storage_cleanup_parking.sql: a row is parked by the settle that
--      records its failure on its tenth attempt or later (the settle returns
--      how many it parked), never by a claim; the queue records each
--      object's owner, and the claim's sweep keeps a queued path only for a
--      live row of that owner (any live row when the owner is unknown, and a
--      live documents row with no owner).
--   M15 _storage_cleanup_caller_waits.sql: the invoker waits 150 s for a
--      run (its wall-clock limit), so it never hangs up before the settle.
--   M16 _storage_cleanup_attempts_at_settle.sql: a claim counts no attempt
--      (it takes rows by attempts, then last_attempt_at, never claimed
--      first, then id); the settle adds one per recorded failure and parks
--      on the tenth; the invoker goes back to a 5 s timeout.
--   M17 _expense_series_through_today.sql: get_expense_summary's monthly
--      series and calculate_monthly_metrics count no expense dated after the
--      owner's day.
-- (M12 _property_performance_keyset.sql is driven by
-- scripts/migration-replay-property-performance.sql, not here.)
--
-- Inside one transaction it rolls back:
--   - as owner A (authenticated): a property expense with no request; the
--     deployed client's maintenance insert (request columns only), which must
--     be derived and categorised repairs; a request/property mismatch, another
--     owner's property, a unit of another property, another owner's request,
--     a zero amount and an unknown category (all refused); a receipt upload
--     under expense/<id>/; moving a maintenance request to another unit;
--   - as owner B: reading, changing and deleting A's expenses, uploading to
--     and listing A's expense folder (all refused or empty); B lapsed: an
--     expense insert (refused with the plan hint);
--   - as postgres: a unit hard delete (its request's costs go with the
--     request, a whole-property cost on it keeps the row with no unit), the
--     receipt's storage owner, and the orphan cleanup of a receipt whose
--     expense is gone;
--   - as postgres: a property hard delete with a unit, a request cost, a
--     unit-linked cost and a unit-linked rule with one generated entry
--     (nothing of the property is left), and an UPDATE of an expense and a
--     rule whose property is gone (accepted) or that moves either to another
--     owner's property (refused);
--   - the recurrences: occurrence dates for a day-31 monthly, a day-30
--     quarterly and a leap-day yearly rule (as postgres); as A, a rule
--     starting two months back (three catch-up rows), one starting in ten
--     days (none), one 13 months back (22023), one on B's property (42501), a
--     direct insert into expense_recurrences, an amount edit, a frequency
--     edit and a restart of a stopped rule; the same call as anon; as B,
--     reading A's rules and squatting A's next slot with A's recurrence_id;
--     as postgres, the generator after a soft-deleted and a hard-deleted
--     occurrence (nothing comes back), and over a due, a stopped, an ended, a
--     soft-deleted-property and a lapsed owner's rule (only the due and the
--     lapsed owner's generate, C-2); as A, calling the generator;
--   - M5: as postgres, a generator run over a rule whose entry is refused
--     and another owner's due rule (the other still generates, the failing
--     one keeps nothing and is logged once); as A, moving a unit to another
--     of A's properties (its request costs, unit cost and rule follow, and
--     the request cost can then be soft-deleted and the rule stopped), and
--     onto a soft-deleted property (refused, 20261230185101; made as the
--     server, its rule stops); clearing, moving later,
--     moving earlier, editing and stopping an ended rule, and extending a
--     running one; soft-deleting a property (its rule stops) and setting it
--     back to active (refused; made as the server), then a generator run
--     (nothing back-filled); as
--     postgres, moving the unit onto owner B's property (refused);
--   - M6: as A, soft-deleting a unit (its rule stops, a whole-property rule
--     does not), setting it back to available (refused; made as the server,
--     the rule stays stopped and cannot be restarted), then a generator run (nothing back-filled); a
--     rule created on, or moved onto, a soft-deleted unit (refused) and onto
--     a live one (allowed); deleting, unmarking and renaming the slug of the
--     default receipt category (refused), renaming its label, reordering it
--     and adding and deleting a custom category (allowed); as postgres, a
--     unit hard delete (its rule stops, with no unit), and a generator run
--     over a live rule on a soft-deleted unit with the rule check off (no
--     entry);
--   - M7: as A, last dates before, on and after a monthly and a quarterly
--     rule's latest entry, on a rule that has added nothing, and an edit of a
--     rule already past that limit that leaves its last date alone; moving an
--     entry off its unit or property, giving it a maintenance request,
--     editing it with its unchanged location, editing and soft-deleting the
--     older entries of a rule moved to another unit, clearing an entry's link
--     and moving it, setting the link again and inserting with it; moving a
--     unit whose rule has entries; as postgres, hard-deleting a unit whose
--     rule has entries, and a privileged insert of an entry off and on its
--     rule's location;
--   - M8: as A, moving an entry of a live rule onto its next due date, after
--     it, past the rule's last date, to the day before, before the rule's
--     first date and onto a taken slot, an edit that keeps the date, moving
--     a stopped rule's entries later (within and past its last date) and an
--     ended rule's entry later (refused) and earlier; as postgres, the
--     same move, an insert past the next due date and that entry's edits;
--     as A, last dates against an entry moved to the day before the next
--     due date (between the last occurrence and it, on it, and again after
--     soft-deleting it) and against an entry moved earlier;
--   - M9: as A, the bounds of a running, a stopped (with and without a last
--     date), an ended and a not-yet-started rule, an entry moved to the
--     running rule's limit and one day past it, last dates against the moved
--     entry, a missing id; as B, A's rule; with no user, any rule;
--   - M11: as A, deleting a document, a document with a blank path, a photo,
--     a maintenance request with a document, a photo and an expense with a
--     receipt (one statement), rows naming owner B's objects (a document,
--     a photo on A's request: nothing queued), objects with no recorded
--     owner (queued only when the path resolves to A), owner_id alone, an
--     unparseable path and a row with no object (nothing queued), and a
--     document delete rolled back; as postgres with no user, a photo naming
--     B's object and a server-written document (queued: trusted); as
--     service_role, claims (paths a live document, lease or photo names are
--     dropped; a row just claimed is not taken again; p_limit 0, 1001 and
--     NULL are refused) and a settle; as postgres, the invoker with a blank
--     URL, with a URL and with an empty queue, and the queue's grants,
--     policies, triggers and cron job;
--   - M14: as postgres with no user, a server-written document naming an
--     ownerless object of B's (queued with B as its owner) and one naming an
--     ownerless object whose path does not parse (queued, owner unknown);
--     the owner every M11 delete queued; as service_role, claims and settles
--     of a queue holding a row at 9 attempts (claimed, then its tenth failure
--     settled: parked, counted once), a row at 10 whose last claim was lost
--     (claimed again, twice, never parked, its attempts unchanged by the
--     claims: M16), a parked row (never claimed), a
--     fresh row (its failure settled: not parked) and a parked row a live
--     document names again (dropped by the sweep); as postgres, the invoker
--     with only parked rows queued (no request), then after the documented
--     retry (parked_at and attempts cleared: one request, and the row is
--     claimed again); as service_role, a claim over queued paths owner A's,
--     owner B's and server-written live documents, leases and photos name,
--     with the queued owner B, A or unknown;
--   - M16: as service_role, a claim of one over two never-failed rows, the
--     lower id claimed before: the row never claimed is taken;
--   - as postgres: EXECUTE for PUBLIC, anon, authenticated and service_role
--     on every new function;
--   - the readers: as A, each reader before and after one whole-property,
--     one same-unit and one other-property expense; then (M17) the monthly
--     series before and after an expense dated today and one dated tomorrow.
-- It prints ONE line of JSON. scripts/migration-replay-assertions.ts
-- (assertExpenses) holds the expected outcome of every case; keep the two in
-- step.
--
-- WHY THE DAYS ARE RELATIVE. create_expense_recurrence bounds p_today with
-- public.owner_local_day, which falls back to the UTC day for any date more
-- than one day away, and its 12-month cap is measured from that day. A fixed
-- historical day cannot drive a catch-up here, so every day below is
-- current_date plus or minus an offset (the rules start on the 1st of a month
-- counted back from current_date), and every payload records counts, month
-- offsets from current_date's month and days of the month, never a date. The
-- clamp cases are the exception: expense_occurrence_date is a pure function of
-- its arguments, so they use fixed dates.
--
-- THE READERS CASE SUBTRACTS, IT DOES NOT WINDOW. By the time it runs, owner A
-- also has the catch-up and generated rows (1st of the month, two months back
-- to this month) and the earlier cases' rows. A window cannot exclude them:
-- current_date - 10 can itself be the 1st of a month, and
-- calculate_monthly_metrics reads whole months. So readers-once reads every
-- reader before and after its own three inserts and records the difference
-- (the other rows are subtracted explicitly), plus two absolute figures that
-- only fixture rows decide: maintenance spend (only the one request-linked
-- row, 50, is active) and the new lease's attributed expenses.
--
-- service_role reads true on every new function here, unlike production: the
-- local stack's default privileges grant EXECUTE on each new public function
-- to anon, authenticated and service_role, and the migrations revoke only
-- PUBLIC, anon and authenticated (granting authenticated back on
-- create_expense_recurrence and get_expense_recurrence_bounds). Production has
-- no function default privileges, so there create_expense_recurrence,
-- get_expense_recurrence_bounds, the M9 helpers and the trigger functions carry
-- no service_role grant and generate_recurring_expenses carries only its
-- explicit one.
--
-- Pure ASCII.

\set ON_ERROR_STOP on
\set QUIET on

begin;

-- An ended plan becomes 'free' for an owner this small (the Free plan's
-- move_ended_plan_to_free trigger). The cases below need one that stays ended,
-- as a larger owner's does, so the trigger is off in this transaction.
alter table public.users disable trigger move_ended_plan_to_free;

select id as owner_a from auth.users where email = 'e2e-owner-a@tenantflow.app' \gset
select id as owner_b from auth.users where email = 'e2e-owner-b@tenantflow.app' \gset

create temp table replay_expenses (label text primary key, payload jsonb not null)
  on commit drop;
-- anon writes one case (create-anon).
grant insert, select on replay_expenses to authenticated, anon;

-- Both owners on an active Max plan: the plan-limit triggers stay out of the
-- way of the properties and units below, and the write guard admits them.
update public.users set subscription_plan = 'max', subscription_status = 'active'
where id in (:'owner_a', :'owner_b');

-- The receipt category the orphan-cleanup documents use (idempotent).
select public.seed_default_document_categories(:'owner_a') as ignored \gset

-- -----------------------------------------------------------------------------
-- Seed, as postgres. Ids: properties ...8001-, units ...8002-, tenants
-- ...8003-, requests ...8004-, expenses ...8005-, leases ...8006-, documents
-- ...8007-, rules ...8008-.
-- -----------------------------------------------------------------------------
insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type)
values
  ('e4000000-0000-4000-8001-00000000a001', :'owner_a', 'Expense A1', '1 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY'),
  ('e4000000-0000-4000-8001-00000000a002', :'owner_a', 'Expense A2', '2 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY'),
  ('e4000000-0000-4000-8001-00000000b001', :'owner_b', 'Expense B1', '3 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');

insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
values
  ('e4000000-0000-4000-8002-00000000a001', :'owner_a', 'e4000000-0000-4000-8001-00000000a001', 'A1', 1000),
  ('e4000000-0000-4000-8002-00000000a002', :'owner_a', 'e4000000-0000-4000-8001-00000000a002', 'A2', 1000),
  ('e4000000-0000-4000-8002-00000000b001', :'owner_b', 'e4000000-0000-4000-8001-00000000b001', 'B1', 900);

insert into public.tenants (id, owner_user_id, first_name, last_name)
values
  ('e4000000-0000-4000-8003-00000000a001', :'owner_a', 'Ada', 'Expense'),
  ('e4000000-0000-4000-8003-00000000b001', :'owner_b', 'Bo', 'Expense');

insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
values
  ('e4000000-0000-4000-8004-00000000a001', :'owner_a', 'e4000000-0000-4000-8002-00000000a001',
   'e4000000-0000-4000-8003-00000000a001', 'Leak', 'Kitchen leak'),
  ('e4000000-0000-4000-8004-00000000b001', :'owner_b', 'e4000000-0000-4000-8002-00000000b001',
   'e4000000-0000-4000-8003-00000000b001', 'Heater', 'Water heater');

select set_config('replay.owner_a', :'owner_a', true) as ignored \gset
select set_config('replay.owner_b', :'owner_b', true) as ignored \gset

-- -----------------------------------------------------------------------------
-- Owner A, as PostgREST would call for the app: the write paths
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner      uuid := current_setting('replay.owner_a')::uuid;
  v_pa1        constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pa2        constant uuid := 'e4000000-0000-4000-8001-00000000a002';
  v_pb         constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_ua1        constant uuid := 'e4000000-0000-4000-8002-00000000a001';
  v_ua2        constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_mra        constant uuid := 'e4000000-0000-4000-8004-00000000a001';
  v_mrb        constant uuid := 'e4000000-0000-4000-8004-00000000b001';
  v_epa        constant uuid := 'e4000000-0000-4000-8005-00000000a001';
  v_category   text;
  v_unit       uuid;
  v_row_owner  uuid;
  v_property   uuid;
  v_constraint text;
  v_visible    bigint;
  c            record;
begin
  -- A cost of the property itself: no request, no unit.
  begin
    insert into public.expenses (id, owner_user_id, property_id, category, amount, expense_date, vendor_name)
    values (v_epa, v_owner, v_pa1, 'insurance', 1200, current_date - 10, 'Policy Insurance Co')
    returning category, unit_id into v_category, v_unit;
    insert into replay_expenses values ('property-expense-insert',
      jsonb_build_object('state', '00000', 'category', v_category, 'unit_is_null', v_unit is null));
  exception when others then
    insert into replay_expenses values ('property-expense-insert',
      jsonb_build_object('state', SQLSTATE, 'category', null, 'unit_is_null', null));
  end;

  -- The deployed client's maintenance insert: the old columns only (D-04,
  -- Pitfall 2). The BEFORE trigger must fill owner, property, unit and
  -- category before NOT NULL and the policy's WITH CHECK run.
  begin
    insert into public.expenses (maintenance_request_id, amount, expense_date, vendor_name)
    values (v_mra, 50, current_date - 20, 'Old Client Co')
    returning owner_user_id, property_id, unit_id, category
    into v_row_owner, v_property, v_unit, v_category;
    insert into replay_expenses values ('old-client-insert',
      jsonb_build_object('state', '00000',
        'owner_is_a', v_row_owner is not distinct from v_owner,
        'property_is_pa1', v_property is not distinct from v_pa1,
        'unit_is_ua1', v_unit is not distinct from v_ua1,
        'category', v_category));
  exception when others then
    insert into replay_expenses values ('old-client-insert',
      jsonb_build_object('state', SQLSTATE, 'owner_is_a', null, 'property_is_pa1', null,
        'unit_is_ua1', null, 'category', null));
  end;

  -- Writes that must be refused, with the guard that refuses each.
  for c in
    select * from (values
      -- A supplied property that disagrees with the request's.
      ('mismatched-property-insert',
       format('insert into public.expenses (maintenance_request_id, property_id, amount, expense_date) values (%L, %L, 10, current_date)',
              v_mra, v_pa2)),
      -- Another owner's property.
      ('cross-owner-property-insert',
       format('insert into public.expenses (owner_user_id, property_id, category, amount, expense_date) values (%L, %L, %L, 10, current_date)',
              v_owner, v_pb, 'insurance')),
      -- A unit of another property.
      ('foreign-unit-insert',
       format('insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date) values (%L, %L, %L, %L, 10, current_date)',
              v_owner, v_pa1, v_ua2, 'utilities')),
      -- Another owner's request: the trigger derives owner B, and the
      -- policy's WITH CHECK refuses it.
      ('foreign-request-insert',
       format('insert into public.expenses (maintenance_request_id, amount, expense_date) values (%L, 10, current_date)',
              v_mrb)),
      ('amount-zero-insert',
       format('insert into public.expenses (owner_user_id, property_id, category, amount, expense_date) values (%L, %L, %L, 0, current_date)',
              v_owner, v_pa1, 'insurance')),
      ('bad-category-insert',
       format('insert into public.expenses (owner_user_id, property_id, category, amount, expense_date) values (%L, %L, %L, 10, current_date)',
              v_owner, v_pa1, 'mortgage'))
    ) as t(label, stmt)
  loop
    begin
      execute c.stmt;
      insert into replay_expenses values (c.label,
        jsonb_build_object('state', '00000', 'constraint', null, 'message', null));
    exception when others then
      get stacked diagnostics v_constraint = constraint_name;
      insert into replay_expenses values (c.label,
        jsonb_build_object('state', SQLSTATE, 'constraint', nullif(v_constraint, ''), 'message', SQLERRM));
    end;
  end loop;

  -- A receipt under the property expense's folder, and A sees it.
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('tenant-documents', 'expense/' || v_epa || '/r.pdf', v_owner);
    select count(*) into v_visible
    from storage.objects o
    where o.bucket_id = 'tenant-documents' and o.name like 'expense/' || v_epa || '/%';
    insert into replay_expenses values ('receipt-upload-a',
      jsonb_build_object('state', '00000', 'visible', v_visible));
  exception when others then
    insert into replay_expenses values ('receipt-upload-a',
      jsonb_build_object('state', SQLSTATE, 'visible', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Owner B against owner A's rows and receipts
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_b', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner_a uuid := current_setting('replay.owner_a')::uuid;
  v_owner_b uuid := current_setting('replay.owner_b')::uuid;
  v_epa     constant uuid := 'e4000000-0000-4000-8005-00000000a001';
  v_rows    bigint;
begin
  begin
    select count(*) into v_rows from public.expenses e where e.owner_user_id = v_owner_a;
    insert into replay_expenses values ('b-select-a', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('b-select-a', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  begin
    update public.expenses set amount = amount + 1 where owner_user_id = v_owner_a;
    get diagnostics v_rows = row_count;
    insert into replay_expenses values ('b-update-a', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('b-update-a', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  begin
    delete from public.expenses where owner_user_id = v_owner_a;
    get diagnostics v_rows = row_count;
    insert into replay_expenses values ('b-delete-a', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('b-delete-a', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('tenant-documents', 'expense/' || v_epa || '/b.pdf', v_owner_b);
    insert into replay_expenses values ('receipt-upload-b', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('receipt-upload-b', jsonb_build_object('state', SQLSTATE));
  end;

  begin
    select count(*) into v_rows
    from storage.objects o
    where o.bucket_id = 'tenant-documents' and o.name like 'expense/' || v_epa || '/%';
    insert into replay_expenses values ('receipt-select-b', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('receipt-select-b', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Owner B lapsed: the RESTRICTIVE expenses_insert_requires_active_plan refuses
-- -----------------------------------------------------------------------------
update public.users set subscription_status = 'canceled' where id = :'owner_b';
set local role authenticated;

do $$
declare
  v_owner_b uuid := current_setting('replay.owner_b')::uuid;
  v_pb      constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_hint    text;
begin
  begin
    insert into public.expenses (owner_user_id, property_id, category, amount, expense_date)
    values (v_owner_b, v_pb, 'insurance', 10, current_date);
    insert into replay_expenses values ('lapsed-insert',
      jsonb_build_object('state', '00000', 'message', null, 'hint', null));
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    insert into replay_expenses values ('lapsed-insert',
      jsonb_build_object('state', SQLSTATE, 'message', SQLERRM, 'hint', nullif(v_hint, '')));
  end;
end
$$;

reset role;
update public.users set subscription_status = 'active' where id = :'owner_b';

-- -----------------------------------------------------------------------------
-- Owner A moves the request to a unit on its other property (C-5)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa2      constant uuid := 'e4000000-0000-4000-8001-00000000a002';
  v_ua2      constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_mra      constant uuid := 'e4000000-0000-4000-8004-00000000a001';
  v_rows     bigint;
  v_unit     uuid;
  v_property uuid;
begin
  begin
    update public.maintenance_requests set unit_id = v_ua2 where id = v_mra;
    get diagnostics v_rows = row_count;
    select e.unit_id, e.property_id into v_unit, v_property
    from public.expenses e where e.vendor_name = 'Old Client Co';
    insert into replay_expenses values ('request-unit-move',
      jsonb_build_object('state', '00000', 'rows', v_rows,
        'unit_is_ua2', v_unit is not distinct from v_ua2,
        'property_is_pa2', v_property is not distinct from v_pa2));
  exception when others then
    insert into replay_expenses values ('request-unit-move',
      jsonb_build_object('state', SQLSTATE, 'rows', null, 'unit_is_ua2', null, 'property_is_pa2', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- As postgres: a unit hard delete, the receipt's storage owner, orphan cleanup
-- -----------------------------------------------------------------------------
do $$
declare
  v_owner    uuid := current_setting('replay.owner_a')::uuid;
  v_pa1      constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_ua3      constant uuid := 'e4000000-0000-4000-8002-00000000a003';
  v_ta       constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra3     constant uuid := 'e4000000-0000-4000-8004-00000000a003';
  v_epa      constant uuid := 'e4000000-0000-4000-8005-00000000a001';
  v_eua3     constant uuid := 'e4000000-0000-4000-8005-00000000a003';
  v_etmp     constant uuid := 'e4000000-0000-4000-8005-00000000a009';
  v_doc_tmp  constant uuid := 'e4000000-0000-4000-8007-00000000a009';
  v_doc_live constant uuid := 'e4000000-0000-4000-8007-00000000a001';
  v_rows     bigint;
begin
  -- A unit with a request and its cost, and a whole-property cost recorded
  -- against the unit. Deleting the unit cascades the request and its cost;
  -- the units FK's SET NULL keeps the property cost with no unit.
  begin
    insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
    values (v_ua3, v_owner, v_pa1, 'A3', 900);
    insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
    values (v_mra3, v_owner, v_ua3, v_ta, 'Roof', 'Roof leak');
    insert into public.expenses (maintenance_request_id, amount, expense_date, vendor_name)
    values (v_mra3, 80, current_date - 30, 'Roof Co');
    insert into public.expenses (id, owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
    values (v_eua3, v_owner, v_pa1, v_ua3, 'utilities', 40, current_date - 30, 'Unit Power Co');

    delete from public.units where id = v_ua3;

    select count(*) into v_rows from public.expenses e where e.maintenance_request_id = v_mra3;
    insert into replay_expenses values ('unit-hard-delete',
      jsonb_build_object('state', '00000', 'request_expenses', v_rows,
        'property_expense_kept', exists (select 1 from public.expenses e where e.id = v_eua3),
        'property_expense_unit_is_null',
          exists (select 1 from public.expenses e where e.id = v_eua3 and e.unit_id is null)));
  exception when others then
    insert into replay_expenses values ('unit-hard-delete',
      jsonb_build_object('state', SQLSTATE, 'request_expenses', null,
        'property_expense_kept', null, 'property_expense_unit_is_null', null));
  end;

  -- The quota lookup charges a receipt with no storage owner to the
  -- expense's owner (C-6).
  begin
    insert into replay_expenses values ('receipt-owner',
      jsonb_build_object('state', '00000', 'is_owner_a',
        public.storage_object_owner('tenant-documents', 'expense/' || v_epa || '/r.pdf')
          is not distinct from v_owner));
  exception when others then
    insert into replay_expenses values ('receipt-owner',
      jsonb_build_object('state', SQLSTATE, 'is_owner_a', null));
  end;

  -- A receipt whose expense is hard-deleted is an orphan; one on a live
  -- expense is not.
  begin
    insert into public.expenses (id, owner_user_id, property_id, category, amount, expense_date, vendor_name)
    values (v_etmp, v_owner, v_pa1, 'supplies', 5, current_date - 40, 'Throwaway Co');
    insert into public.documents (id, entity_type, entity_id, owner_user_id, document_type, file_path, storage_url, title)
    values
      (v_doc_tmp, 'expense', v_etmp, v_owner, 'receipt',
       'expense/' || v_etmp || '/t.pdf', 'expense/' || v_etmp || '/t.pdf', 'Throwaway receipt'),
      (v_doc_live, 'expense', v_epa, v_owner, 'receipt',
       'expense/' || v_epa || '/r.pdf', 'expense/' || v_epa || '/r.pdf', 'Insurance receipt');
    delete from public.expenses where id = v_etmp;
    perform public.cleanup_orphan_documents();
    insert into replay_expenses values ('orphan-cleanup',
      jsonb_build_object('state', '00000',
        'orphan_kept', exists (select 1 from public.documents d where d.id = v_doc_tmp),
        'live_kept', exists (select 1 from public.documents d where d.id = v_doc_live)));
  exception when others then
    insert into replay_expenses values ('orphan-cleanup',
      jsonb_build_object('state', SQLSTATE, 'orphan_kept', null, 'live_kept', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- As postgres: a property hard delete, and a write to its orphaned rows
-- -----------------------------------------------------------------------------
-- property-hard-delete deletes a property that has a unit, a request cost, a
-- unit-linked cost and a unit-linked rule with one generated entry. Postgres
-- runs every first-level cascade of the delete (units, expenses,
-- expense_recurrences) before any cascade those cascades queue (the units
-- FK's and the rule FK's SET NULL), so the expenses and the rule are deleted
-- by their own property cascades before a SET NULL could update them.
-- property-vanished-update is the write the triggers' vanished-property
-- return exists for (an UPDATE that keeps property_id after the property is
-- gone, which no cascade makes today): with both check triggers set to fire
-- ALWAYS, it deletes the property under session_replication_role = replica
-- (so no FK action or FK check fires, and only those two triggers do),
-- clears the orphaned expense's and rule's unit, tries to move each to owner
-- B's property (still refused), and undoes all of it, the trigger mode
-- included, by raising inside its own block.
do $$
declare
  v_owner        uuid := current_setting('replay.owner_a')::uuid;
  v_pa3          constant uuid := 'e4000000-0000-4000-8001-00000000a003';
  v_pa4          constant uuid := 'e4000000-0000-4000-8001-00000000a004';
  v_pb           constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_ua4          constant uuid := 'e4000000-0000-4000-8002-00000000a004';
  v_ua5          constant uuid := 'e4000000-0000-4000-8002-00000000a005';
  v_ta           constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra4         constant uuid := 'e4000000-0000-4000-8004-00000000a004';
  v_eua4         constant uuid := 'e4000000-0000-4000-8005-00000000a004';
  v_eua5         constant uuid := 'e4000000-0000-4000-8005-00000000a005';
  v_rule4        constant uuid := 'e4000000-0000-4000-8008-00000000a005';
  v_rule5        constant uuid := 'e4000000-0000-4000-8008-00000000a006';
  v_month        date := date_trunc('month', current_date)::date;
  v_seeded       bigint;
  v_generated    bigint;
  v_expense      text;
  v_rule         text;
  v_expense_move text;
  v_rule_move    text;
begin
  -- A property with a unit, a request on the unit and its cost, a
  -- whole-property cost recorded against the unit, and a unit-linked monthly
  -- rule with this month's entry generated.
  begin
    insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type)
    values (v_pa3, v_owner, 'Expense A3', '4 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');
    insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
    values (v_ua4, v_owner, v_pa3, 'A4', 900);
    insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
    values (v_mra4, v_owner, v_ua4, v_ta, 'Gutter', 'Gutter leak');
    insert into public.expenses (maintenance_request_id, amount, expense_date, vendor_name)
    values (v_mra4, 60, current_date - 30, 'Gutter Co');
    insert into public.expenses (id, owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
    values (v_eua4, v_owner, v_pa3, v_ua4, 'utilities', 45, current_date - 30, 'Unit Water Co');
    insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                            frequency, start_date, next_due_date, active)
    values (v_rule4, v_owner, v_pa3, v_ua4, 'utilities', 'Rule Water Co', 30, 'monthly', v_month, v_month, true);
    perform public.generate_recurring_expenses();
    select count(*) into v_generated from public.expenses e where e.recurrence_id = v_rule4;
    select count(*) into v_seeded from public.expenses e where e.property_id = v_pa3;

    delete from public.properties where id = v_pa3;

    insert into replay_expenses values ('property-hard-delete', jsonb_build_object(
      'state', '00000', 'generated', v_generated, 'seeded_expenses', v_seeded,
      'expenses_left', (select count(*) from public.expenses e where e.property_id = v_pa3),
      'rules_left', (select count(*) from public.expense_recurrences r where r.property_id = v_pa3)));
  exception when others then
    insert into replay_expenses values ('property-hard-delete', jsonb_build_object(
      'state', SQLSTATE, 'generated', null, 'seeded_expenses', null,
      'expenses_left', null, 'rules_left', null));
  end;

  begin
    begin
      insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type)
      values (v_pa4, v_owner, 'Expense A4', '5 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY');
      insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
      values (v_ua5, v_owner, v_pa4, 'A5', 900);
      insert into public.expenses (id, owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
      values (v_eua5, v_owner, v_pa4, v_ua5, 'utilities', 45, current_date - 30, 'Orphan Water Co');
      insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                              frequency, start_date, next_due_date, active)
      values (v_rule5, v_owner, v_pa4, v_ua5, 'utilities', 'Orphan Rule Co', 30, 'monthly',
              current_date + 10, current_date + 10, true);

      -- supautils lets postgres SET this parameter, not set_config() it.
      alter table public.expenses enable always trigger trg_expenses_derive_and_check;
      alter table public.expense_recurrences enable always trigger trg_expense_recurrences_check;
      execute 'set local session_replication_role = replica';
      delete from public.properties where id = v_pa4;

      begin
        update public.expenses set unit_id = null where id = v_eua5;
        v_expense := '00000';
      exception when others then
        v_expense := SQLSTATE;
      end;
      begin
        update public.expense_recurrences set unit_id = null where id = v_rule5;
        v_rule := '00000';
      exception when others then
        v_rule := SQLSTATE;
      end;
      begin
        update public.expenses set property_id = v_pb where id = v_eua5;
        v_expense_move := '00000';
      exception when others then
        v_expense_move := SQLSTATE;
      end;
      begin
        update public.expense_recurrences set property_id = v_pb where id = v_rule5;
        v_rule_move := '00000';
      exception when others then
        v_rule_move := SQLSTATE;
      end;

      execute 'set local session_replication_role = origin';
      raise exception 'replay: undo the vanished property' using errcode = 'P0001';
    exception when others then
      if SQLERRM <> 'replay: undo the vanished property' then
        raise;
      end if;
    end;
    insert into replay_expenses values ('property-vanished-update', jsonb_build_object(
      'state', '00000', 'expense_state', v_expense, 'rule_state', v_rule,
      'expense_move_state', v_expense_move, 'rule_move_state', v_rule_move,
      'orphans_undone', not exists (select 1 from public.expenses e where e.id = v_eua5),
      'triggers_undone', (select bool_and(t.tgenabled = 'O') from pg_trigger t
        where t.tgname in ('trg_expenses_derive_and_check', 'trg_expense_recurrences_check'))));
  exception when others then
    insert into replay_expenses values ('property-vanished-update', jsonb_build_object(
      'state', SQLSTATE, 'expense_state', null, 'rule_state', null,
      'expense_move_state', null, 'rule_move_state', null, 'orphans_undone', null,
      'triggers_undone', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- The clamp (as postgres: expense_occurrence_date has no client grant). The
-- anchor day, capped at each month's last day, computed from the start every
-- time (never chained), as generate_lease_rent_charges clamps (D-13).
-- -----------------------------------------------------------------------------
do $$
begin
  begin
    insert into replay_expenses values ('occurrence-dates', jsonb_build_object(
      'state', '00000',
      'monthly', (select string_agg(to_char(public.expense_occurrence_date('2026-01-31', 1, n), 'YYYY-MM-DD'), ',' order by n)
                  from generate_series(0, 3) as n),
      'quarterly', (select string_agg(to_char(public.expense_occurrence_date('2025-11-30', 3, n), 'YYYY-MM-DD'), ',' order by n)
                    from generate_series(0, 2) as n),
      'yearly', (select string_agg(to_char(public.expense_occurrence_date('2024-02-29', 12, n), 'YYYY-MM-DD'), ',' order by n)
                 from generate_series(0, 2) as n)));
  exception when others then
    insert into replay_expenses values ('occurrence-dates', jsonb_build_object(
      'state', SQLSTATE, 'monthly', null, 'quarterly', null, 'yearly', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- Owner A: rules through the RPC and the table
-- -----------------------------------------------------------------------------
set local role authenticated;

do $$
declare
  v_owner   uuid := current_setting('replay.owner_a')::uuid;
  v_pa1     constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pb      constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_rule    uuid;
  v_rows    bigint;
  v_months  text;
  v_days    text;
  v_next    date;
begin
  -- First date the 1st of the month two months back: three catch-up rows
  -- (that month, last month, this month), next due the 1st of next month.
  begin
    v_rule := public.create_expense_recurrence(v_pa1, null, 'mortgage_interest', 'Chase', 1500, null,
      'monthly', date_trunc('month', current_date - interval '2 months')::date, null, current_date);
    perform set_config('replay.rule_catch_up', v_rule::text, true);
    select count(*),
      string_agg(((date_part('year', e.expense_date) - date_part('year', current_date)) * 12
        + date_part('month', e.expense_date) - date_part('month', current_date))::int::text, ','
        order by e.expense_date),
      string_agg(date_part('day', e.expense_date)::int::text, ',' order by e.expense_date)
    into v_rows, v_months, v_days
    from public.expenses e where e.recurrence_id = v_rule;
    select r.next_due_date into v_next from public.expense_recurrences r where r.id = v_rule;
    insert into replay_expenses values ('create-catch-up', jsonb_build_object(
      'state', '00000', 'rows', v_rows, 'months', v_months, 'days', v_days,
      'next_due_month', ((date_part('year', v_next) - date_part('year', current_date)) * 12
        + date_part('month', v_next) - date_part('month', current_date))::int,
      'next_due_day', date_part('day', v_next)::int));
  exception when others then
    insert into replay_expenses values ('create-catch-up', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'months', null, 'days', null,
      'next_due_month', null, 'next_due_day', null));
  end;

  -- A future first date: no rows, next due the first date.
  begin
    v_rule := public.create_expense_recurrence(v_pa1, null, 'insurance', 'Future Insurance Co', 300, null,
      'monthly', current_date + 10, null, current_date);
    perform set_config('replay.rule_future', v_rule::text, true);
    select count(*) into v_rows from public.expenses e where e.recurrence_id = v_rule;
    select r.next_due_date into v_next from public.expense_recurrences r where r.id = v_rule;
    insert into replay_expenses values ('create-future', jsonb_build_object(
      'state', '00000', 'rows', v_rows, 'next_due_offset', v_next - current_date));
  exception when others then
    insert into replay_expenses values ('create-future', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'next_due_offset', null));
  end;

  -- A first date 13 months back: past the 12-month cap.
  begin
    perform public.create_expense_recurrence(v_pa1, null, 'insurance', null, 100, null,
      'monthly', (current_date - interval '13 months')::date, null, current_date);
    insert into replay_expenses values ('create-cap', jsonb_build_object('state', '00000', 'message', null));
  exception when others then
    insert into replay_expenses values ('create-cap', jsonb_build_object('state', SQLSTATE, 'message', SQLERRM));
  end;

  -- Owner B's property.
  begin
    perform public.create_expense_recurrence(v_pb, null, 'insurance', null, 100, null,
      'monthly', current_date, null, current_date);
    insert into replay_expenses values ('create-cross-owner', jsonb_build_object('state', '00000', 'message', null));
  exception when others then
    insert into replay_expenses values ('create-cross-owner', jsonb_build_object('state', SQLSTATE, 'message', SQLERRM));
  end;

  -- The RPC is the only insert path (C-8).
  begin
    insert into public.expense_recurrences (owner_user_id, property_id, category, amount, frequency, start_date, next_due_date)
    values (v_owner, v_pa1, 'insurance', 100, 'monthly', current_date, current_date);
    insert into replay_expenses values ('direct-rule-insert', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('direct-rule-insert', jsonb_build_object('state', SQLSTATE));
  end;

  -- The amount is editable; the frequency is not (column grant, C-8).
  begin
    update public.expense_recurrences set amount = 1600
    where id = nullif(current_setting('replay.rule_catch_up', true), '')::uuid;
    get diagnostics v_rows = row_count;
    insert into replay_expenses values ('rule-update-amount', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('rule-update-amount', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  begin
    update public.expense_recurrences set frequency = 'yearly'
    where id = nullif(current_setting('replay.rule_catch_up', true), '')::uuid;
    insert into replay_expenses values ('rule-update-frequency', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('rule-update-frequency', jsonb_build_object('state', SQLSTATE));
  end;

  -- Stopping the future rule works; restarting it is refused (UI-14 in the
  -- database). The catch-up rule stays active for the generator cases.
  begin
    update public.expense_recurrences set active = false
    where id = nullif(current_setting('replay.rule_future', true), '')::uuid;
    get diagnostics v_rows = row_count;
  exception when others then
    v_rows := null;
  end;
  begin
    update public.expense_recurrences set active = true
    where id = nullif(current_setting('replay.rule_future', true), '')::uuid;
    insert into replay_expenses values ('rule-reactivate', jsonb_build_object(
      'stop_rows', v_rows, 'state', '00000', 'message', null));
  exception when others then
    insert into replay_expenses values ('rule-reactivate', jsonb_build_object(
      'stop_rows', v_rows, 'state', SQLSTATE, 'message', SQLERRM));
  end;

  -- The generator is service_role only.
  begin
    perform public.generate_recurring_expenses();
    insert into replay_expenses values ('generator-auth', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('generator-auth', jsonb_build_object('state', SQLSTATE));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- anon: no EXECUTE on the RPC
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true) as ignored \gset
set local role anon;

do $$
begin
  begin
    perform public.create_expense_recurrence('e4000000-0000-4000-8001-00000000a001'::uuid, null, 'insurance',
      null, 100, null, 'monthly', current_date, null, current_date);
    insert into replay_expenses values ('create-anon', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('create-anon', jsonb_build_object('state', SQLSTATE));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- Owner B against owner A's rule
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_b', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner_a uuid := current_setting('replay.owner_a')::uuid;
  v_owner_b uuid := current_setting('replay.owner_b')::uuid;
  v_pb      constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_rows    bigint;
begin
  begin
    select count(*) into v_rows from public.expense_recurrences r where r.owner_user_id = v_owner_a;
    insert into replay_expenses values ('b-select-rule', jsonb_build_object('state', '00000', 'rows', v_rows));
  exception when others then
    insert into replay_expenses values ('b-select-rule', jsonb_build_object('state', SQLSTATE, 'rows', null));
  end;

  -- Squatting A's next slot (recurrence_id, the 1st of next month) would make
  -- the generator's ON CONFLICT DO NOTHING skip A's entry.
  begin
    insert into public.expenses (owner_user_id, property_id, category, amount, expense_date, recurrence_id)
    values (v_owner_b, v_pb, 'insurance', 10,
      date_trunc('month', current_date + interval '1 month')::date,
      nullif(current_setting('replay.rule_catch_up', true), '')::uuid);
    insert into replay_expenses values ('b-squat-recurrence', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('b-squat-recurrence', jsonb_build_object('state', SQLSTATE));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- The generator, as pg_cron runs it (postgres)
-- -----------------------------------------------------------------------------
do $$
declare
  v_rule   uuid := nullif(current_setting('replay.rule_catch_up', true), '')::uuid;
  v_latest date := date_trunc('month', current_date)::date;
  v_middle date := date_trunc('month', current_date - interval '1 month')::date;
  v_first  integer;
  v_second integer;
  v_status text;
  v_rows   bigint;
  v_hard   bigint;
  v_next   date;
begin
  -- The owner soft-deletes this month's entry and hard-deletes last month's;
  -- next due is set back to this month's date. The generator works from next
  -- due only, and the soft-deleted row still holds its slot (D-11), so
  -- neither comes back.
  begin
    update public.expenses set status = 'inactive'
    where recurrence_id = v_rule and expense_date = v_latest;
    delete from public.expenses where recurrence_id = v_rule and expense_date = v_middle;
    update public.expense_recurrences set next_due_date = v_latest where id = v_rule;
    v_first := public.generate_recurring_expenses();
    v_second := public.generate_recurring_expenses();
    select e.status into v_status
    from public.expenses e where e.recurrence_id = v_rule and e.expense_date = v_latest;
    select count(*) into v_rows
    from public.expenses e where e.recurrence_id = v_rule and e.expense_date = v_latest;
    select count(*) into v_hard
    from public.expenses e where e.recurrence_id = v_rule and e.expense_date = v_middle;
    select r.next_due_date into v_next from public.expense_recurrences r where r.id = v_rule;
    insert into replay_expenses values ('generator-no-resurrect', jsonb_build_object(
      'state', '00000', 'first', v_first, 'second', v_second, 'status', v_status,
      'rows_on_date', v_rows, 'hard_deleted_rows', v_hard,
      'next_due_month', ((date_part('year', v_next) - date_part('year', current_date)) * 12
        + date_part('month', v_next) - date_part('month', current_date))::int,
      'next_due_day', date_part('day', v_next)::int));
  exception when others then
    insert into replay_expenses values ('generator-no-resurrect', jsonb_build_object(
      'state', SQLSTATE, 'first', null, 'second', null, 'status', null,
      'rows_on_date', null, 'hard_deleted_rows', null, 'next_due_month', null, 'next_due_day', null));
  end;
end
$$;

do $$
declare
  v_owner_a    uuid := current_setting('replay.owner_a')::uuid;
  v_owner_b    uuid := current_setting('replay.owner_b')::uuid;
  v_pa1        constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pa2        constant uuid := 'e4000000-0000-4000-8001-00000000a002';
  v_pb         constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_due        constant uuid := 'e4000000-0000-4000-8008-00000000a001';
  v_stopped    constant uuid := 'e4000000-0000-4000-8008-00000000a002';
  v_ended      constant uuid := 'e4000000-0000-4000-8008-00000000a003';
  v_deleted    constant uuid := 'e4000000-0000-4000-8008-00000000a004';
  v_lapsed     constant uuid := 'e4000000-0000-4000-8008-00000000b001';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_three_back date := date_trunc('month', current_date - interval '3 months')::date;
  v_first      integer;
  v_second     integer;
  v_lapsed_rows integer;
  v_returned   integer;
begin
  -- Five rules, all due since two months back: an active one, a stopped one,
  -- one that ended before its next due date, one on a soft-deleted property,
  -- and an active one of a lapsed owner (issue #1158, replacing C-2: it waits
  -- while the plan is lapsed, and the first run after it returns adds every
  -- missed occurrence).
  begin
    update public.properties set status = 'inactive' where id = v_pa2;
    update public.users set subscription_status = 'canceled' where id = v_owner_b;
    insert into public.expense_recurrences (id, owner_user_id, property_id, category, vendor_name, amount,
                                            frequency, start_date, end_date, next_due_date, active)
    values
      (v_due,     v_owner_a, v_pa1, 'utilities', 'Due Power Co',        100, 'monthly', v_two_back,   null,             v_two_back, true),
      (v_stopped, v_owner_a, v_pa1, 'utilities', 'Stopped Power Co',    100, 'monthly', v_two_back,   null,             v_two_back, false),
      (v_ended,   v_owner_a, v_pa1, 'utilities', 'Ended Power Co',      100, 'monthly', v_three_back, v_three_back + 5, v_two_back, true),
      (v_deleted, v_owner_a, v_pa2, 'utilities', 'Deleted Property Co', 100, 'monthly', v_two_back,   null,             v_two_back, true),
      (v_lapsed,  v_owner_b, v_pb,  'insurance', 'Lapsed Owner Co',     100, 'monthly', v_two_back,   null,             v_two_back, true);
    v_first := public.generate_recurring_expenses();
    v_second := public.generate_recurring_expenses();
    v_lapsed_rows := (select count(*) from public.expenses e where e.recurrence_id = v_lapsed);
    update public.users set subscription_status = 'active' where id = v_owner_b;
    v_returned := public.generate_recurring_expenses();
    insert into replay_expenses values ('generator-catch-up', jsonb_build_object(
      'state', '00000', 'first', v_first, 'second', v_second, 'returned', v_returned,
      'active_rows', (select count(*) from public.expenses e where e.recurrence_id = v_due),
      'stopped_rows', (select count(*) from public.expenses e where e.recurrence_id = v_stopped),
      'ended_rows', (select count(*) from public.expenses e where e.recurrence_id = v_ended),
      'inactive_property_rows', (select count(*) from public.expenses e where e.recurrence_id = v_deleted),
      'lapsed_owner_rows', v_lapsed_rows,
      'returned_owner_rows', (select count(*) from public.expenses e where e.recurrence_id = v_lapsed)));
  exception when others then
    insert into replay_expenses values ('generator-catch-up', jsonb_build_object(
      'state', SQLSTATE, 'first', null, 'second', null, 'returned', null, 'active_rows', null,
      'stopped_rows', null, 'ended_rows', null, 'inactive_property_rows', null,
      'lapsed_owner_rows', null, 'returned_owner_rows', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M5 _expense_rule_safety.sql (as postgres): one failing rule does not stop
-- the run
-- -----------------------------------------------------------------------------
-- Owner A's rule names a unit of another property (the state a unit move left
-- before M5; made here with the rule check disabled for one UPDATE, since M5
-- no longer lets a move leave it). Its first entry is refused 23514. Owner
-- B's rule, due since two months back and sorting after it, must still
-- generate its three entries, the failing rule must keep nothing (no entry,
-- next_due_date unchanged), and the run must log it in one user_errors row.
-- The block undoes itself, the trigger state included, by raising.
do $$
declare
  v_owner_a  uuid := current_setting('replay.owner_a')::uuid;
  v_owner_b  uuid := current_setting('replay.owner_b')::uuid;
  v_pa1      constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pb       constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_ua2      constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_failing  constant uuid := 'e4000000-0000-4000-8008-00000000c001';
  v_other    constant uuid := 'e4000000-0000-4000-8008-00000000c002';
  v_two_back date := date_trunc('month', current_date - interval '2 months')::date;
  v_inserted integer;
  v_failing_rows bigint;
  v_other_rows   bigint;
  v_next         date;
  v_log          jsonb;
  v_logs         bigint;
begin
  begin
    begin
      insert into public.expense_recurrences (id, owner_user_id, property_id, category, vendor_name, amount,
                                              frequency, start_date, next_due_date, active)
      values
        (v_failing, v_owner_a, v_pa1, 'utilities', 'Failing Power Co', 100, 'monthly', v_two_back, v_two_back, true),
        (v_other,   v_owner_b, v_pb,  'insurance', 'Other Owner Co',   100, 'monthly', v_two_back, v_two_back, true);
      alter table public.expense_recurrences disable trigger trg_expense_recurrences_check;
      update public.expense_recurrences set unit_id = v_ua2 where id = v_failing;
      alter table public.expense_recurrences enable trigger trg_expense_recurrences_check;

      v_inserted := public.generate_recurring_expenses();

      select count(*) into v_failing_rows from public.expenses e where e.recurrence_id = v_failing;
      select count(*) into v_other_rows from public.expenses e where e.recurrence_id = v_other;
      select r.next_due_date into v_next from public.expense_recurrences r where r.id = v_failing;
      select count(*), min(ue.context::text)::jsonb into v_logs, v_log
      from public.user_errors ue where ue.error_code = 'RECURRING_EXPENSE_FAILURE';

      raise exception 'replay: undo the failing rule' using errcode = 'P0001';
    exception when others then
      if SQLERRM <> 'replay: undo the failing rule' then
        raise;
      end if;
    end;
    insert into replay_expenses values ('generator-isolates-failure', jsonb_build_object(
      'state', '00000', 'inserted', v_inserted, 'failing_rows', v_failing_rows,
      'other_rows', v_other_rows,
      'failing_next_due_month', ((date_part('year', v_next) - date_part('year', current_date)) * 12
        + date_part('month', v_next) - date_part('month', current_date))::int,
      'logs', v_logs,
      'logged_failed', (v_log->>'failed')::int,
      'logged_rule_is_failing', (v_log->'rules'->0->>'rule_id') is not distinct from v_failing::text,
      'logged_sqlstate', v_log->'rules'->0->>'sqlstate',
      'undone', not exists (select 1 from public.expense_recurrences r where r.id in (v_failing, v_other))
        and (select t.tgenabled = 'O' from pg_trigger t where t.tgname = 'trg_expense_recurrences_check')));
  exception when others then
    insert into replay_expenses values ('generator-isolates-failure', jsonb_build_object(
      'state', SQLSTATE, 'inserted', null, 'failing_rows', null, 'other_rows', null,
      'failing_next_due_month', null, 'logs', null, 'logged_failed', null,
      'logged_rule_is_failing', null, 'logged_sqlstate', null, 'undone', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M5 (seed, as postgres): a unit to move, an ended rule, a property to
-- soft-delete
-- -----------------------------------------------------------------------------
-- unit-move: unit A6 on property A5 has a maintenance request with one cost,
-- a second request cost whose unit was cleared, a cost of the unit with no
-- request, and a future rule; unit A7 on A5 has a future rule and is moved
-- onto soft-deleted property A7. rule-ended-extend: an ended rule (its next
-- due date past its last date) and a running one with a later last date.
-- property-soft-delete-stops-rules: property A8 with a rule due since two
-- months back.
do $$
declare
  v_owner     uuid := current_setting('replay.owner_a')::uuid;
  v_pa1       constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pa5       constant uuid := 'e4000000-0000-4000-8001-00000000a005';
  v_pa6       constant uuid := 'e4000000-0000-4000-8001-00000000a006';
  v_pa7       constant uuid := 'e4000000-0000-4000-8001-00000000a007';
  v_pa8       constant uuid := 'e4000000-0000-4000-8001-00000000a008';
  v_ua6       constant uuid := 'e4000000-0000-4000-8002-00000000a006';
  v_ua7       constant uuid := 'e4000000-0000-4000-8002-00000000a007';
  v_ta        constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra6      constant uuid := 'e4000000-0000-4000-8004-00000000a006';
  v_era6      constant uuid := 'e4000000-0000-4000-8005-00000000a006';
  v_eua6      constant uuid := 'e4000000-0000-4000-8005-00000000a007';
  v_enull6    constant uuid := 'e4000000-0000-4000-8005-00000000a008';
  v_rule6     constant uuid := 'e4000000-0000-4000-8008-00000000a007';
  v_rule7     constant uuid := 'e4000000-0000-4000-8008-00000000a008';
  v_ended     constant uuid := 'e4000000-0000-4000-8008-00000000a009';
  v_running   constant uuid := 'e4000000-0000-4000-8008-00000000a00a';
  v_rule8     constant uuid := 'e4000000-0000-4000-8008-00000000a00b';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_three_back date := date_trunc('month', current_date - interval '3 months')::date;
begin
  insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
  values
    (v_pa5, v_owner, 'Expense A5', '6 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
    (v_pa6, v_owner, 'Expense A6', '7 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
    (v_pa7, v_owner, 'Expense A7', '8 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'inactive'),
    (v_pa8, v_owner, 'Expense A8', '9 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');
  insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount)
  values
    (v_ua6, v_owner, v_pa5, 'A6', 900),
    (v_ua7, v_owner, v_pa5, 'A7', 900);
  insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
  values (v_mra6, v_owner, v_ua6, v_ta, 'Boiler', 'Boiler noise');
  insert into public.expenses (id, maintenance_request_id, amount, expense_date, vendor_name)
  values
    (v_era6, v_mra6, 70, current_date - 30, 'Boiler Co'),
    (v_enull6, v_mra6, 20, current_date - 30, 'Boiler Parts Co');
  update public.expenses set unit_id = null where id = v_enull6;
  insert into public.expenses (id, owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
  values (v_eua6, v_owner, v_pa5, v_ua6, 'utilities', 35, current_date - 30, 'Unit Gas Co');
  insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                          frequency, start_date, end_date, next_due_date, active)
  values
    (v_rule6,   v_owner, v_pa5, v_ua6, 'utilities', 'Moved Rule Co',   30, 'monthly', current_date + 10, null, current_date + 10, true),
    (v_rule7,   v_owner, v_pa5, v_ua7, 'utilities', 'Parked Rule Co',  30, 'monthly', current_date + 10, null, current_date + 10, true),
    (v_ended,   v_owner, v_pa1, null,  'utilities', 'Ended Rule Co',   30, 'monthly', v_three_back, v_three_back + 5, v_two_back, true),
    (v_running, v_owner, v_pa1, null,  'utilities', 'Running Rule Co', 30, 'monthly', current_date + 10, current_date + 40, current_date + 10, true),
    (v_rule8,   v_owner, v_pa8, null,  'utilities', 'Deleted Rule Co', 30, 'monthly', v_two_back, null, v_two_back, true);
end
$$;

-- -----------------------------------------------------------------------------
-- M5, as owner A: move units, extend an ended rule, soft-delete a property
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa1       constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pa6       constant uuid := 'e4000000-0000-4000-8001-00000000a006';
  v_pa7       constant uuid := 'e4000000-0000-4000-8001-00000000a007';
  v_pa8       constant uuid := 'e4000000-0000-4000-8001-00000000a008';
  v_ua6       constant uuid := 'e4000000-0000-4000-8002-00000000a006';
  v_ua7       constant uuid := 'e4000000-0000-4000-8002-00000000a007';
  v_era6      constant uuid := 'e4000000-0000-4000-8005-00000000a006';
  v_eua6      constant uuid := 'e4000000-0000-4000-8005-00000000a007';
  v_enull6    constant uuid := 'e4000000-0000-4000-8005-00000000a008';
  v_rule6     constant uuid := 'e4000000-0000-4000-8008-00000000a007';
  v_rule7     constant uuid := 'e4000000-0000-4000-8008-00000000a008';
  v_ended     constant uuid := 'e4000000-0000-4000-8008-00000000a009';
  v_running   constant uuid := 'e4000000-0000-4000-8008-00000000a00a';
  v_rule8     constant uuid := 'e4000000-0000-4000-8008-00000000a00b';
  v_three_back date := date_trunc('month', current_date - interval '3 months')::date;
  v_rows      bigint;
  v_rows7     bigint;
  v_soft      text;
  v_soft_rows bigint;
  v_stop      text;
  v_clear     text;
  v_clear_msg text;
  v_extend    text;
  v_shorten   text;
  v_amount    text;
  v_running_s text;
  v_ended_stop text;
  v_delete    text;
  v_active    boolean;
  v_restore   text;
  v_parked    text;
  v_claims    constant text := current_setting('request.jwt.claims');
begin
  -- unit-move: the owner moves unit A6 to property A6, then soft-deletes the
  -- two request costs and stops the rule (all refused before M5; soft
  -- deleting them also keeps readers-once's maintenance spend at the
  -- old-client row alone). Moving unit A7 onto soft-deleted property A7 is
  -- refused; the same move made as the server stops its rule.
  begin
    update public.units set property_id = v_pa6 where id = v_ua6;
    get diagnostics v_rows = row_count;
    begin
      update public.units set property_id = v_pa7 where id = v_ua7;
      v_parked := '00000';
    exception when others then
      v_parked := SQLSTATE;
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
    update public.units set property_id = v_pa7 where id = v_ua7;
    get diagnostics v_rows7 = row_count;
    perform set_config('request.jwt.claims', v_claims, true);
    perform set_config('role', 'authenticated', true);
    begin
      update public.expenses set status = 'inactive' where id in (v_era6, v_enull6);
      get diagnostics v_soft_rows = row_count;
      v_soft := '00000';
    exception when others then
      v_soft := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set active = false where id = v_rule6;
      v_stop := '00000';
    exception when others then
      v_stop := SQLSTATE;
    end;
    insert into replay_expenses values ('unit-move', jsonb_build_object(
      'state', '00000', 'rows', v_rows, 'parked_state', v_parked, 'parked_rows', v_rows7,
      'request_expense_moved', exists (select 1 from public.expenses e where e.id = v_era6 and e.property_id = v_pa6),
      'unitless_request_expense_moved', exists (select 1 from public.expenses e where e.id = v_enull6 and e.property_id = v_pa6),
      'unit_expense_moved', exists (select 1 from public.expenses e where e.id = v_eua6 and e.property_id = v_pa6),
      'rule_moved', exists (select 1 from public.expense_recurrences r where r.id = v_rule6 and r.property_id = v_pa6),
      'parked_rule_moved', exists (select 1 from public.expense_recurrences r where r.id = v_rule7 and r.property_id = v_pa7),
      'parked_rule_active', (select r.active from public.expense_recurrences r where r.id = v_rule7),
      'soft_delete_state', v_soft, 'soft_deleted_rows', v_soft_rows, 'stop_state', v_stop));
  exception when others then
    insert into replay_expenses values ('unit-move', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'parked_state', null, 'parked_rows', null, 'request_expense_moved', null,
      'unitless_request_expense_moved', null, 'unit_expense_moved', null, 'rule_moved', null,
      'parked_rule_moved', null, 'parked_rule_active', null, 'soft_delete_state', null,
      'soft_deleted_rows', null, 'stop_state', null));
  end;

  -- rule-ended-extend: an ended rule's last date cannot be cleared or moved
  -- to on or after its next due date; it can move earlier, take an amount
  -- edit and be stopped. A running rule's last date can move later.
  begin
    begin
      update public.expense_recurrences set end_date = null where id = v_ended;
      v_clear := '00000';
      v_clear_msg := null;
    exception when others then
      v_clear := SQLSTATE;
      v_clear_msg := SQLERRM;
    end;
    begin
      update public.expense_recurrences set end_date = current_date + 30 where id = v_ended;
      v_extend := '00000';
    exception when others then
      v_extend := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = v_three_back + 1 where id = v_ended;
      v_shorten := '00000';
    exception when others then
      v_shorten := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set amount = 45 where id = v_ended;
      v_amount := '00000';
    exception when others then
      v_amount := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = current_date + 400 where id = v_running;
      v_running_s := '00000';
    exception when others then
      v_running_s := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set active = false where id = v_ended;
      v_ended_stop := '00000';
    exception when others then
      v_ended_stop := SQLSTATE;
    end;
    insert into replay_expenses values ('rule-ended-extend', jsonb_build_object(
      'state', '00000', 'clear_state', v_clear, 'clear_message', v_clear_msg,
      'extend_state', v_extend, 'shorten_state', v_shorten, 'amount_state', v_amount,
      'running_extend_state', v_running_s, 'stop_state', v_ended_stop));
  exception when others then
    insert into replay_expenses values ('rule-ended-extend', jsonb_build_object(
      'state', SQLSTATE, 'clear_state', null, 'clear_message', null, 'extend_state', null,
      'shorten_state', null, 'amount_state', null, 'running_extend_state', null,
      'stop_state', null));
  end;

  -- property-soft-delete-stops-rules, part 1: the owner soft-deletes
  -- property A8 (its rule stops), then tries to set it back to active
  -- through the API (refused). The server sets it back, for part 2.
  begin
    begin
      update public.properties set status = 'inactive' where id = v_pa8;
      v_delete := '00000';
    exception when others then
      v_delete := SQLSTATE;
    end;
    select r.active into v_active from public.expense_recurrences r where r.id = v_rule8;
    begin
      update public.properties set status = 'active' where id = v_pa8;
      v_restore := '00000';
    exception when others then
      v_restore := SQLSTATE;
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
    update public.properties set status = 'active' where id = v_pa8;
    perform set_config('request.jwt.claims', v_claims, true);
    perform set_config('role', 'authenticated', true);
    perform set_config('replay.soft_delete_state', v_delete, true);
    perform set_config('replay.soft_delete_rule_active', coalesce(v_active::text, 'null'), true);
    perform set_config('replay.restore_state', v_restore, true);
  exception when others then
    perform set_config('replay.soft_delete_state', SQLSTATE, true);
  end;
end
$$;

reset role;

-- property-soft-delete-stops-rules, part 2 (as postgres, as pg_cron runs
-- it): the generator adds nothing for the stopped rule of the reactivated
-- property, and the soft delete stopped no other property's rule.
do $$
declare
  v_rule8 constant uuid := 'e4000000-0000-4000-8008-00000000a00b';
  v_active text := nullif(current_setting('replay.soft_delete_rule_active', true), '');
begin
  begin
    perform public.generate_recurring_expenses();
    insert into replay_expenses values ('property-soft-delete-stops-rules', jsonb_build_object(
      'state', coalesce(nullif(current_setting('replay.soft_delete_state', true), ''), 'unset'),
      'rule_active_after_delete', case v_active when 'true' then to_jsonb(true)
                                                when 'false' then to_jsonb(false)
                                                else 'null'::jsonb end,
      'restore_state', nullif(current_setting('replay.restore_state', true), ''),
      'rule_active_after_restore', (select r.active from public.expense_recurrences r where r.id = v_rule8),
      'rows_after_run', (select count(*) from public.expenses e where e.recurrence_id = v_rule8),
      'other_rule_active', (select r.active from public.expense_recurrences r
                             where r.id = nullif(current_setting('replay.rule_catch_up', true), '')::uuid)));
  exception when others then
    insert into replay_expenses values ('property-soft-delete-stops-rules', jsonb_build_object(
      'state', SQLSTATE, 'rule_active_after_delete', null, 'restore_state', null,
      'rule_active_after_restore', null, 'rows_after_run', null, 'other_rule_active', null));
  end;
end
$$;

-- The cross-owner move (as postgres; authenticated cannot make it): moving
-- unit A6 onto owner B's property is refused, because its costs would land on
-- another account's property.
do $$
declare
  v_pb  constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_ua6 constant uuid := 'e4000000-0000-4000-8002-00000000a006';
begin
  begin
    update public.units set property_id = v_pb where id = v_ua6;
    insert into replay_expenses values ('unit-move-cross-owner', jsonb_build_object('state', '00000'));
  exception when others then
    insert into replay_expenses values ('unit-move-cross-owner', jsonb_build_object('state', SQLSTATE));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M6 _expense_lifecycle_safety.sql (seed, as postgres): units to delete, a
-- soft-deleted unit, rules on them
-- -----------------------------------------------------------------------------
-- On property A1: unit L8 with a rule due since two months back (not yet
-- generated) and a future whole-property rule; unit L9 with a future rule;
-- unit L10, already soft-deleted.
do $$
declare
  v_owner      uuid := current_setting('replay.owner_a')::uuid;
  v_pa1        constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_ua8        constant uuid := 'e4000000-0000-4000-8002-00000000a008';
  v_ua9        constant uuid := 'e4000000-0000-4000-8002-00000000a009';
  v_ua10       constant uuid := 'e4000000-0000-4000-8002-00000000a00a';
  v_rule_soft  constant uuid := 'e4000000-0000-4000-8008-00000000a00c';
  v_rule_other constant uuid := 'e4000000-0000-4000-8008-00000000a00d';
  v_rule_hard  constant uuid := 'e4000000-0000-4000-8008-00000000a00e';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
begin
  insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount, status)
  values
    (v_ua8,  v_owner, v_pa1, 'L8',  900, 'available'),
    (v_ua9,  v_owner, v_pa1, 'L9',  900, 'available'),
    (v_ua10, v_owner, v_pa1, 'L10', 900, 'inactive');
  insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                          frequency, start_date, end_date, next_due_date, active)
  values
    (v_rule_soft,  v_owner, v_pa1, v_ua8, 'utilities', 'Unit Deleted Co', 30, 'monthly', v_two_back, null, v_two_back, true),
    (v_rule_other, v_owner, v_pa1, null,  'utilities', 'Whole Place Co',  30, 'monthly', current_date + 10, null, current_date + 10, true),
    (v_rule_hard,  v_owner, v_pa1, v_ua9, 'utilities', 'Unit Gone Co',    30, 'monthly', current_date + 10, null, current_date + 10, true);
end
$$;

-- -----------------------------------------------------------------------------
-- M6, as owner A: soft-delete a unit, point rules at a soft-deleted unit,
-- try to delete or unlock a default document category
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa1         constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_ua8         constant uuid := 'e4000000-0000-4000-8002-00000000a008';
  v_ua10        constant uuid := 'e4000000-0000-4000-8002-00000000a00a';
  v_rule_soft   constant uuid := 'e4000000-0000-4000-8008-00000000a00c';
  v_rule_other  constant uuid := 'e4000000-0000-4000-8008-00000000a00d';
  v_owner       uuid := (select auth.uid());
  v_rows        bigint;
  v_active      boolean;
  v_restore     text;
  v_restart     text;
  v_claims      constant text := current_setting('request.jwt.claims');
  v_create      text;
  v_create_msg  text;
  v_point       text;
  v_point_msg   text;
  v_live        text;
  v_receipt     uuid;
  v_del_default bigint;
  v_flip        text;
  v_slug        text;
  v_label_rows  bigint;
  v_reorder     text;
  v_custom      uuid;
  v_del_custom  bigint;
begin
  -- unit-soft-delete-stops-rules, part 1: the owner deletes unit L8 as the
  -- app does (status inactive); its rule stops and the whole-property rule
  -- does not. Setting the unit back to available through the API is refused;
  -- the server doing it does not restart the rule, and neither can the owner.
  begin
    update public.units set status = 'inactive' where id = v_ua8;
    get diagnostics v_rows = row_count;
    select r.active into v_active from public.expense_recurrences r where r.id = v_rule_soft;
    begin
      update public.units set status = 'available' where id = v_ua8;
      v_restore := '00000';
    exception when others then
      v_restore := SQLSTATE;
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
    update public.units set status = 'available' where id = v_ua8;
    perform set_config('request.jwt.claims', v_claims, true);
    perform set_config('role', 'authenticated', true);
    begin
      update public.expense_recurrences set active = true where id = v_rule_soft;
      v_restart := '00000';
    exception when others then
      v_restart := SQLSTATE;
    end;
    perform set_config('replay.unit_soft_delete', jsonb_build_object(
      'state', '00000', 'rows', v_rows, 'rule_active_after_delete', v_active,
      'restore_state', v_restore, 'restart_state', v_restart,
      'other_rule_active', (select r.active from public.expense_recurrences r where r.id = v_rule_other))::text, true);
  exception when others then
    perform set_config('replay.unit_soft_delete', jsonb_build_object('state', SQLSTATE)::text, true);
  end;

  -- rule-on-deleted-unit: a new rule on soft-deleted unit L10, and moving a
  -- live rule onto it, are refused; moving that rule onto a live unit (L8,
  -- back to available above) is not.
  begin
    begin
      perform public.create_expense_recurrence(
        v_pa1, v_ua10, 'utilities', 'Deleted Unit Co', 30, null, 'monthly',
        current_date + 10, null, current_date);
      v_create := '00000';
      v_create_msg := null;
    exception when others then
      v_create := SQLSTATE;
      v_create_msg := SQLERRM;
    end;
    begin
      update public.expense_recurrences set unit_id = v_ua10 where id = v_rule_other;
      v_point := '00000';
      v_point_msg := null;
    exception when others then
      v_point := SQLSTATE;
      v_point_msg := SQLERRM;
    end;
    begin
      update public.expense_recurrences set unit_id = v_ua8 where id = v_rule_other;
      v_live := '00000';
    exception when others then
      v_live := SQLSTATE;
    end;
    insert into replay_expenses values ('rule-on-deleted-unit', jsonb_build_object(
      'state', '00000', 'create_state', v_create, 'create_message', v_create_msg,
      'point_state', v_point, 'point_message', v_point_msg, 'live_unit_state', v_live,
      'rules_on_deleted_unit', (select count(*) from public.expense_recurrences r where r.unit_id = v_ua10)));
  exception when others then
    insert into replay_expenses values ('rule-on-deleted-unit', jsonb_build_object(
      'state', SQLSTATE, 'create_state', null, 'create_message', null, 'point_state', null,
      'point_message', null, 'live_unit_state', null, 'rules_on_deleted_unit', null));
  end;

  -- category-defaults: the owner cannot delete the seeded receipt category,
  -- unmark it as a default or rename its slug; can rename its label, reorder
  -- it through the RPC, and add and delete a custom category.
  begin
    select c.id into v_receipt from public.document_categories c
     where c.owner_user_id = v_owner and c.slug = 'receipt';
    delete from public.document_categories where id = v_receipt;
    get diagnostics v_del_default = row_count;
    begin
      update public.document_categories set is_default = false where id = v_receipt;
      v_flip := '00000';
    exception when others then
      v_flip := SQLSTATE;
    end;
    begin
      update public.document_categories set slug = 'receipt_old' where id = v_receipt;
      v_slug := '00000';
    exception when others then
      v_slug := SQLSTATE;
    end;
    update public.document_categories set label = 'Receipts' where id = v_receipt;
    get diagnostics v_label_rows = row_count;
    begin
      perform public.reorder_document_categories(
        jsonb_build_array(jsonb_build_object('id', v_receipt, 'sort_order', 25)));
      v_reorder := '00000';
    exception when others then
      v_reorder := SQLSTATE;
    end;
    insert into public.document_categories (owner_user_id, slug, label, sort_order, is_default)
    values (v_owner, 'replay_custom', 'Replay custom', 1000, false)
    returning id into v_custom;
    delete from public.document_categories where id = v_custom;
    get diagnostics v_del_custom = row_count;
    insert into replay_expenses values ('category-defaults', jsonb_build_object(
      'state', '00000', 'found', v_receipt is not null,
      'delete_default_rows', v_del_default, 'flip_state', v_flip, 'slug_state', v_slug,
      'label_rows', v_label_rows, 'reorder_state', v_reorder,
      'delete_custom_rows', v_del_custom,
      'receipt_kept', exists (select 1 from public.document_categories c
                               where c.id = v_receipt and c.slug = 'receipt' and c.is_default)));
  exception when others then
    insert into replay_expenses values ('category-defaults', jsonb_build_object(
      'state', SQLSTATE, 'found', null, 'delete_default_rows', null, 'flip_state', null,
      'slug_state', null, 'label_rows', null, 'reorder_state', null,
      'delete_custom_rows', null, 'receipt_kept', null));
  end;
end
$$;

reset role;

-- M6, as postgres (as pg_cron runs the generator; authenticated may delete a
-- unit, but the replay's owner policies on units are not guaranteed).
do $$
declare
  v_owner      uuid := current_setting('replay.owner_a')::uuid;
  v_pa1        constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_ua9        constant uuid := 'e4000000-0000-4000-8002-00000000a009';
  v_ua10       constant uuid := 'e4000000-0000-4000-8002-00000000a00a';
  v_rule_soft  constant uuid := 'e4000000-0000-4000-8008-00000000a00c';
  v_rule_hard  constant uuid := 'e4000000-0000-4000-8008-00000000a00e';
  v_skipped    constant uuid := 'e4000000-0000-4000-8008-00000000c003';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_soft       jsonb := nullif(current_setting('replay.unit_soft_delete', true), '')::jsonb;
  v_rows       bigint;
  v_next       date;
begin
  -- unit-soft-delete-stops-rules, part 2: the next run adds nothing for the
  -- stopped rule of the reactivated unit.
  begin
    perform public.generate_recurring_expenses();
    insert into replay_expenses values ('unit-soft-delete-stops-rules',
      coalesce(v_soft, jsonb_build_object('state', 'unset'))
      || jsonb_build_object(
        'rule_active_after_restore', (select r.active from public.expense_recurrences r where r.id = v_rule_soft),
        'rows_after_run', (select count(*) from public.expenses e where e.recurrence_id = v_rule_soft)));
  exception when others then
    insert into replay_expenses values ('unit-soft-delete-stops-rules', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'rule_active_after_delete', null, 'restore_state', null,
      'restart_state', null, 'other_rule_active', null, 'rule_active_after_restore', null,
      'rows_after_run', null));
  end;

  -- unit-hard-delete-stops-rules: deleting unit L9 stops its rule, and the
  -- FK's set null still clears the unit (it is not widened to a live
  -- whole-property rule).
  begin
    delete from public.units where id = v_ua9;
    get diagnostics v_rows = row_count;
    insert into replay_expenses values ('unit-hard-delete-stops-rules', jsonb_build_object(
      'state', '00000', 'rows', v_rows,
      'rule_kept', exists (select 1 from public.expense_recurrences r where r.id = v_rule_hard),
      'rule_unit_is_null', exists (select 1 from public.expense_recurrences r
                                    where r.id = v_rule_hard and r.unit_id is null),
      'rule_active', (select r.active from public.expense_recurrences r where r.id = v_rule_hard)));
  exception when others then
    insert into replay_expenses values ('unit-hard-delete-stops-rules', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'rule_kept', null, 'rule_unit_is_null', null,
      'rule_active', null));
  end;

  -- generator-skips-deleted-unit: the generator's own skip, with the rule
  -- check off for the whole block so it alone keeps a live rule on
  -- soft-deleted unit L10 (due since two months back) from generating. The
  -- block undoes itself, the trigger state included, by raising.
  begin
    begin
      alter table public.expense_recurrences disable trigger trg_expense_recurrences_check;
      insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                              frequency, start_date, next_due_date, active)
      values (v_skipped, v_owner, v_pa1, v_ua10, 'utilities', 'Skipped Unit Co', 30, 'monthly',
              v_two_back, v_two_back, true);
      perform public.generate_recurring_expenses();
      select count(*) into v_rows from public.expenses e where e.recurrence_id = v_skipped;
      select r.next_due_date into v_next from public.expense_recurrences r where r.id = v_skipped;
      alter table public.expense_recurrences enable trigger trg_expense_recurrences_check;
      raise exception 'replay: undo the skipped rule' using errcode = 'P0001';
    exception when others then
      if SQLERRM <> 'replay: undo the skipped rule' then
        raise;
      end if;
    end;
    insert into replay_expenses values ('generator-skips-deleted-unit', jsonb_build_object(
      'state', '00000', 'rows', v_rows,
      'next_due_month', ((date_part('year', v_next) - date_part('year', current_date)) * 12
        + date_part('month', v_next) - date_part('month', current_date))::int,
      'undone', not exists (select 1 from public.expense_recurrences r where r.id = v_skipped)
        and (select t.tgenabled = 'O' from pg_trigger t where t.tgname = 'trg_expense_recurrences_check')));
  exception when others then
    insert into replay_expenses values ('generator-skips-deleted-unit', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'next_due_month', null, 'undone', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M7 _expense_invariants.sql (seed, as postgres): a property with four units,
-- a second property, a maintenance request, a legacy rule
-- -----------------------------------------------------------------------------
-- Property A11 with units L11 (a maintenance request on it), L12, L13 (hard
-- deleted below) and L14 (moved to property A12 below). The legacy rule's
-- last date is already before the entries it added (this month's): a state
-- M7 refuses to write, inserted here past the UPDATE-only check, so the case
-- shows an edit that leaves end_date alone still goes through.
do $$
declare
  v_owner    uuid := current_setting('replay.owner_a')::uuid;
  v_pa11     constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_pa12     constant uuid := 'e4000000-0000-4000-8001-00000000a012';
  v_ua11     constant uuid := 'e4000000-0000-4000-8002-00000000a011';
  v_ua12     constant uuid := 'e4000000-0000-4000-8002-00000000a012';
  v_ua13     constant uuid := 'e4000000-0000-4000-8002-00000000a013';
  v_ua14     constant uuid := 'e4000000-0000-4000-8002-00000000a014';
  v_ta       constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra11    constant uuid := 'e4000000-0000-4000-8004-00000000a011';
  v_legacy   constant uuid := 'e4000000-0000-4000-8008-00000000a011';
  v_two_back date := date_trunc('month', current_date - interval '2 months')::date;
begin
  insert into public.properties (id, owner_user_id, name, address_line1, city, state, postal_code, property_type, status)
  values
    (v_pa11, v_owner, 'Expense A11', '11 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active'),
    (v_pa12, v_owner, 'Expense A12', '12 Expense St', 'Austin', 'TX', '78701', 'SINGLE_FAMILY', 'active');
  insert into public.units (id, owner_user_id, property_id, unit_number, rent_amount, status)
  values
    (v_ua11, v_owner, v_pa11, 'L11', 900, 'available'),
    (v_ua12, v_owner, v_pa11, 'L12', 900, 'available'),
    (v_ua13, v_owner, v_pa11, 'L13', 900, 'available'),
    (v_ua14, v_owner, v_pa11, 'L14', 900, 'available');
  insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
  values (v_mra11, v_owner, v_ua11, v_ta, 'Gutter', 'Gutter repair');
  insert into public.expense_recurrences (id, owner_user_id, property_id, unit_id, category, vendor_name, amount,
                                          frequency, start_date, end_date, next_due_date, active)
  values (v_legacy, v_owner, v_pa11, null, 'utilities', 'Legacy Rule Co', 30, 'monthly',
          v_two_back, v_two_back + 3, date_trunc('month', current_date + interval '1 month')::date, true);
end
$$;

-- -----------------------------------------------------------------------------
-- M7, as owner A: last dates, entry locations, links
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa11       constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_pa12       constant uuid := 'e4000000-0000-4000-8001-00000000a012';
  v_ua11       constant uuid := 'e4000000-0000-4000-8002-00000000a011';
  v_ua12       constant uuid := 'e4000000-0000-4000-8002-00000000a012';
  v_ua13       constant uuid := 'e4000000-0000-4000-8002-00000000a013';
  v_ua14       constant uuid := 'e4000000-0000-4000-8002-00000000a014';
  v_mra11      constant uuid := 'e4000000-0000-4000-8004-00000000a011';
  v_legacy     constant uuid := 'e4000000-0000-4000-8008-00000000a011';
  v_owner      uuid := (select auth.uid());
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_one_back   date := date_trunc('month', current_date - interval '1 month')::date;
  v_four_back  date := date_trunc('month', current_date - interval '4 months')::date;
  v_this       date := date_trunc('month', current_date)::date;
  v_monthly    uuid;
  v_quarterly  uuid;
  v_future     uuid;
  v_located    uuid;
  v_moving     uuid;
  v_doomed     uuid;
  v_entry      uuid;
  v_other      uuid;
  v_rows       bigint;
  v_before     text;
  v_before_msg text;
  v_on_entry   text;
  v_q_before   text;
  v_q_on_entry text;
  v_none       text;
  v_none_start text;
  v_legacy_s   text;
  v_unit_clear text;
  v_unit_msg   text;
  v_unit_move  text;
  v_prop_move  text;
  v_prop_msg   text;
  v_same       text;
  v_request    text;
  v_rule_unit  text;
  v_old_edit   text;
  v_old_delete text;
  v_clear      text;
  v_after      text;
  v_relink     text;
  v_relink_msg text;
  v_insert     text;
  v_move_rows  bigint;
  v_move_edit  text;
begin
  -- rule-last-date-before-entry: a monthly rule from two months back has
  -- added this month's entry (its next due date is next month's), so a last
  -- date the day before it is refused (22023, with the entry's date as the
  -- app prints it) and that entry's own date is not. A quarterly rule from
  -- four months back has added last month's entry: the step is honoured. A
  -- rule that has added nothing takes a last date on its first date (and
  -- the table CHECK still refuses one before it). The legacy rule takes an
  -- edit that sends its unchanged last date, and a stop.
  begin
    v_monthly := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Last Date Co', 25, null,
      'monthly', v_two_back, null, current_date);
    v_quarterly := public.create_expense_recurrence(v_pa11, null, 'insurance', 'Quarter Co', 90, null,
      'quarterly', v_four_back, null, current_date);
    v_future := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Future Co', 25, null,
      'monthly', current_date + 10, null, current_date);
    begin
      update public.expense_recurrences set end_date = v_this - 1 where id = v_monthly;
      v_before := '00000';
      v_before_msg := null;
    exception when others then
      v_before := SQLSTATE;
      v_before_msg := SQLERRM;
    end;
    begin
      update public.expense_recurrences set end_date = v_this where id = v_monthly;
      v_on_entry := '00000';
    exception when others then
      v_on_entry := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = v_one_back - 1 where id = v_quarterly;
      v_q_before := '00000';
    exception when others then
      v_q_before := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = v_one_back where id = v_quarterly;
      v_q_on_entry := '00000';
    exception when others then
      v_q_on_entry := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = current_date + 10 where id = v_future;
      v_none := '00000';
    exception when others then
      v_none := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = current_date + 9 where id = v_future;
      v_none_start := '00000';
    exception when others then
      v_none_start := SQLSTATE;
    end;
    begin
      update public.expense_recurrences
         set amount = 31, end_date = v_two_back + 3
       where id = v_legacy;
      update public.expense_recurrences set active = false where id = v_legacy;
      v_legacy_s := '00000';
    exception when others then
      v_legacy_s := SQLSTATE;
    end;
    insert into replay_expenses values ('rule-last-date-before-entry', jsonb_build_object(
      'state', '00000',
      'monthly_rows', (select count(*) from public.expenses e where e.recurrence_id = v_monthly),
      'before_state', v_before,
      'before_message', regexp_replace(v_before_msg, '[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}', '<date>'),
      'before_message_date_is_entry', position(to_char(v_this, 'Mon FMDD, YYYY') in v_before_msg) > 0,
      'on_entry_state', v_on_entry,
      'quarterly_rows', (select count(*) from public.expenses e where e.recurrence_id = v_quarterly),
      'quarterly_before_state', v_q_before,
      'quarterly_on_entry_state', v_q_on_entry,
      'no_entry_state', v_none,
      'no_entry_before_start_state', v_none_start,
      'legacy_edit_state', v_legacy_s));
  exception when others then
    insert into replay_expenses values ('rule-last-date-before-entry', jsonb_build_object(
      'state', SQLSTATE, 'monthly_rows', null, 'before_state', null, 'before_message', null,
      'before_message_date_is_entry', null, 'on_entry_state', null, 'quarterly_rows', null,
      'quarterly_before_state', null, 'quarterly_on_entry_state', null, 'no_entry_state', null,
      'no_entry_before_start_state', null, 'legacy_edit_state', null));
  end;

  -- entry-location-locked: an entry of a rule on unit L11 cannot lose its
  -- unit or change unit, a whole-property entry cannot move to another
  -- property, and neither can take a maintenance request; an
  -- edit that sends its unchanged location can. After the owner moves the
  -- rule to unit L12, the older entries (still on L11) can be edited and
  -- soft-deleted. Clearing an entry's link frees its location; setting the
  -- link again, or inserting an expense with it, is refused.
  begin
    v_located := public.create_expense_recurrence(v_pa11, v_ua11, 'utilities', 'Located Co', 25, null,
      'monthly', v_two_back, null, current_date);
    select e.id into v_entry from public.expenses e
     where e.recurrence_id = v_located and e.expense_date = v_two_back;
    select e.id into v_other from public.expenses e
     where e.recurrence_id = v_located and e.expense_date = v_one_back;
    begin
      update public.expenses set unit_id = null where id = v_entry;
      v_unit_clear := '00000';
      v_unit_msg := null;
    exception when others then
      v_unit_clear := SQLSTATE;
      v_unit_msg := SQLERRM;
    end;
    begin
      update public.expenses set unit_id = v_ua12 where id = v_entry;
      v_unit_move := '00000';
    exception when others then
      v_unit_move := SQLSTATE;
    end;
    -- A whole-property entry (the monthly rule's first) moved to property
    -- A12: the unit check has nothing to refuse, the entry check does.
    begin
      update public.expenses set property_id = v_pa12
       where recurrence_id = v_monthly and expense_date = v_two_back;
      v_prop_move := '00000';
      v_prop_msg := null;
    exception when others then
      v_prop_move := SQLSTATE;
      v_prop_msg := SQLERRM;
    end;
    begin
      update public.expenses set property_id = v_pa11, unit_id = v_ua11, amount = 41 where id = v_entry;
      v_same := '00000';
    exception when others then
      v_same := SQLSTATE;
    end;
    begin
      update public.expenses set maintenance_request_id = v_mra11 where id = v_entry;
      v_request := '00000';
    exception when others then
      v_request := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set unit_id = v_ua12 where id = v_located;
      v_rule_unit := '00000';
    exception when others then
      v_rule_unit := SQLSTATE;
    end;
    begin
      update public.expenses set amount = 43 where id = v_entry;
      v_old_edit := '00000';
    exception when others then
      v_old_edit := SQLSTATE;
    end;
    begin
      update public.expenses set status = 'inactive' where id = v_other;
      v_old_delete := '00000';
    exception when others then
      v_old_delete := SQLSTATE;
    end;
    begin
      update public.expenses set recurrence_id = null where id = v_entry;
      v_clear := '00000';
    exception when others then
      v_clear := SQLSTATE;
    end;
    begin
      update public.expenses set unit_id = v_ua12 where id = v_entry;
      v_after := '00000';
    exception when others then
      v_after := SQLSTATE;
    end;
    begin
      update public.expenses set unit_id = v_ua12, recurrence_id = v_located where id = v_entry;
      v_relink := '00000';
      v_relink_msg := null;
    exception when others then
      v_relink := SQLSTATE;
      v_relink_msg := SQLERRM;
    end;
    begin
      insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, recurrence_id)
      values (v_owner, v_pa11, v_ua12, 'utilities', 25,
              date_trunc('month', current_date + interval '1 month')::date, v_located);
      v_insert := '00000';
    exception when others then
      v_insert := SQLSTATE;
    end;
    perform set_config('replay.located_rule', v_located::text, true);
    insert into replay_expenses values ('entry-location-locked', jsonb_build_object(
      'state', '00000',
      'unit_clear_state', v_unit_clear, 'unit_clear_message', v_unit_msg,
      'unit_change_state', v_unit_move,
      'property_change_state', v_prop_move, 'property_change_message', v_prop_msg,
      'same_location_state', v_same,
      'request_state', v_request,
      'rule_unit_state', v_rule_unit,
      'old_entry_edit_state', v_old_edit,
      'old_entry_delete_state', v_old_delete,
      'clear_state', v_clear,
      'move_after_clear_state', v_after,
      'relink_state', v_relink, 'relink_message', v_relink_msg,
      'insert_link_state', v_insert,
      'entries_on_l11', (select count(*) from public.expenses e
                          where e.recurrence_id = v_located and e.unit_id = v_ua11 and e.property_id = v_pa11)));
  exception when others then
    insert into replay_expenses values ('entry-location-locked', jsonb_build_object(
      'state', SQLSTATE, 'unit_clear_state', null, 'unit_clear_message', null, 'unit_change_state', null,
      'property_change_state', null, 'property_change_message', null, 'same_location_state', null,
      'request_state', null, 'rule_unit_state', null, 'old_entry_edit_state', null,
      'old_entry_delete_state', null, 'clear_state', null, 'move_after_clear_state', null,
      'relink_state', null, 'relink_message', null, 'insert_link_state', null, 'entries_on_l11', null));
  end;

  -- entry-follows-unit-move: moving unit L14, whose rule has added two
  -- entries, to property A12 moves the entries and the rule (M5), and an
  -- entry can be edited after the move.
  begin
    v_moving := public.create_expense_recurrence(v_pa11, v_ua14, 'utilities', 'Moving Co', 25, null,
      'monthly', v_one_back, null, current_date);
    update public.units set property_id = v_pa12 where id = v_ua14;
    get diagnostics v_move_rows = row_count;
    begin
      update public.expenses set amount = 26
       where recurrence_id = v_moving and expense_date = v_one_back;
      v_move_edit := '00000';
    exception when others then
      v_move_edit := SQLSTATE;
    end;
    insert into replay_expenses values ('entry-follows-unit-move', jsonb_build_object(
      'state', '00000', 'rows', v_move_rows,
      'entries', (select count(*) from public.expenses e where e.recurrence_id = v_moving),
      'entries_moved', (select count(*) from public.expenses e
                         where e.recurrence_id = v_moving and e.property_id = v_pa12 and e.unit_id = v_ua14),
      'rule_moved', exists (select 1 from public.expense_recurrences r where r.id = v_moving and r.property_id = v_pa12),
      'edit_state', v_move_edit));
  exception when others then
    insert into replay_expenses values ('entry-follows-unit-move', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'entries', null, 'entries_moved', null, 'rule_moved', null,
      'edit_state', null));
  end;

  -- entry-unit-hard-delete, part 1: a rule on unit L13 with two entries; the
  -- unit is hard-deleted as postgres below.
  begin
    v_doomed := public.create_expense_recurrence(v_pa11, v_ua13, 'utilities', 'Doomed Co', 25, null,
      'monthly', v_one_back, null, current_date);
    perform set_config('replay.doomed_rule', v_doomed::text, true);
  exception when others then
    perform set_config('replay.doomed_rule', '', true);
  end;
end
$$;

reset role;

-- M7, as postgres (as pg_cron and a privileged write run).
do $$
declare
  v_owner    uuid := current_setting('replay.owner_a')::uuid;
  v_pa11     constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_ua11     constant uuid := 'e4000000-0000-4000-8002-00000000a011';
  v_ua12     constant uuid := 'e4000000-0000-4000-8002-00000000a012';
  v_ua13     constant uuid := 'e4000000-0000-4000-8002-00000000a013';
  v_located  uuid := nullif(current_setting('replay.located_rule', true), '')::uuid;
  v_doomed   uuid := nullif(current_setting('replay.doomed_rule', true), '')::uuid;
  v_rows     bigint;
  v_mismatch text;
  v_link     text;
begin
  -- entry-unit-hard-delete, part 2: deleting unit L13 keeps the rule's two
  -- entries with no unit (the FK's set null passes the entry check) and
  -- stops the rule (M6).
  begin
    delete from public.units where id = v_ua13;
    get diagnostics v_rows = row_count;
    insert into replay_expenses values ('entry-unit-hard-delete', jsonb_build_object(
      'state', '00000', 'rows', v_rows,
      'entries_kept', (select count(*) from public.expenses e where e.recurrence_id = v_doomed),
      'entries_unit_is_null', (select count(*) from public.expenses e
                                where e.recurrence_id = v_doomed and e.unit_id is null and e.property_id = v_pa11),
      'rule_active', (select r.active from public.expense_recurrences r where r.id = v_doomed)));
  exception when others then
    insert into replay_expenses values ('entry-unit-hard-delete', jsonb_build_object(
      'state', SQLSTATE, 'rows', null, 'entries_kept', null, 'entries_unit_is_null', null,
      'rule_active', null));
  end;

  -- privileged-entry-link: a privileged write may add an entry, but only on
  -- the rule's property and unit (the rule is on L12 since the case above).
  begin
    begin
      insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, recurrence_id)
      values (v_owner, v_pa11, v_ua11, 'utilities', 25, current_date + 400, v_located);
      v_mismatch := '00000';
    exception when others then
      v_mismatch := SQLSTATE;
    end;
    begin
      insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, recurrence_id)
      values (v_owner, v_pa11, v_ua12, 'utilities', 25, current_date + 400, v_located);
      v_link := '00000';
    exception when others then
      v_link := SQLSTATE;
    end;
    insert into replay_expenses values ('privileged-entry-link', jsonb_build_object(
      'state', '00000', 'mismatch_state', v_mismatch, 'link_state', v_link));
  exception when others then
    insert into replay_expenses values ('privileged-entry-link', jsonb_build_object(
      'state', SQLSTATE, 'mismatch_state', null, 'link_state', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M8 _expense_entry_date_guard.sql, as owner A: an entry's date and its rule's
-- next due date
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa11       constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_one_back   date := date_trunc('month', current_date - interval '1 month')::date;
  v_this       date := date_trunc('month', current_date)::date;
  v_next       date := date_trunc('month', current_date + interval '1 month')::date;
  v_live       uuid;
  v_bounded    uuid;
  v_stopped    uuid;
  v_ended      uuid;
  v_entry      uuid;
  v_older      uuid;
  v_on_next    text;
  v_on_msg     text;
  v_after      text;
  v_eve        text;
  v_pre_start  text;
  v_taken      text;
  v_same_date  text;
  v_past_end   text;
  v_stop_move  text;
  v_end_move   text;
  v_end_msg    text;
  v_end_early  text;
  v_past_msg   text;
  v_stop_end   uuid;
  v_stop_in    text;
  v_stop_out   text;
  v_stop_msg   text;
begin
  -- entry-date-before-next-due: a monthly rule from two months back has added
  -- this month's entry and its next due date is next month's first. Moving
  -- an entry onto that date or after it is refused (22023, with the date as
  -- the app prints it), so the generator's next slot stays free; the day
  -- before it, a date before the rule's first date and an edit that keeps
  -- the date are not; a taken slot is refused by the unique index (23505). A
  -- live rule with a last date refuses a date past it too, with the
  -- next-due message (the tighter bound). A stopped rule adds nothing more,
  -- so its entries may move later, up to its last date when it has one
  -- (after it: 22023, the last-date message); an ended rule's entry may not
  -- move after its last date and may move earlier.
  begin
    v_live := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Next Due Co', 25, null,
      'monthly', v_two_back, null, current_date);
    select e.id into v_entry from public.expenses e
     where e.recurrence_id = v_live and e.expense_date = v_this;
    select e.id into v_older from public.expenses e
     where e.recurrence_id = v_live and e.expense_date = v_one_back;
    begin
      update public.expenses set expense_date = v_next where id = v_entry;
      v_on_next := '00000';
      v_on_msg := null;
    exception when others then
      v_on_next := SQLSTATE;
      v_on_msg := SQLERRM;
    end;
    begin
      update public.expenses set expense_date = v_next + 5 where id = v_entry;
      v_after := '00000';
    exception when others then
      v_after := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_next - 1 where id = v_entry;
      v_eve := '00000';
    exception when others then
      v_eve := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_two_back - 10 where id = v_older;
      v_pre_start := '00000';
    exception when others then
      v_pre_start := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_two_back where id = v_entry;
      v_taken := '00000';
    exception when others then
      v_taken := SQLSTATE;
    end;
    begin
      update public.expenses set amount = 27, expense_date = v_next - 1 where id = v_entry;
      v_same_date := '00000';
    exception when others then
      v_same_date := SQLSTATE;
    end;
    v_bounded := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounded Co', 25, null,
      'monthly', v_one_back, v_next + 60, current_date);
    begin
      update public.expenses set expense_date = v_next + 70
       where recurrence_id = v_bounded and expense_date = v_one_back;
      v_past_end := '00000';
      v_past_msg := null;
    exception when others then
      v_past_end := SQLSTATE;
      v_past_msg := SQLERRM;
    end;
    v_stopped := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Stopped Co', 25, null,
      'monthly', v_one_back, null, current_date);
    update public.expense_recurrences set active = false where id = v_stopped;
    begin
      update public.expenses set expense_date = v_next
       where recurrence_id = v_stopped and expense_date = v_this;
      v_stop_move := '00000';
    exception when others then
      v_stop_move := SQLSTATE;
    end;
    v_ended := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Ended Co', 25, null,
      'monthly', v_one_back, v_this, current_date);
    begin
      update public.expenses set expense_date = v_next
       where recurrence_id = v_ended and expense_date = v_this;
      v_end_move := '00000';
      v_end_msg := null;
    exception when others then
      v_end_move := SQLSTATE;
      v_end_msg := SQLERRM;
    end;
    begin
      update public.expenses set expense_date = v_this - 3
       where recurrence_id = v_ended and expense_date = v_this;
      v_end_early := '00000';
    exception when others then
      v_end_early := SQLSTATE;
    end;
    v_stop_end := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Stopped End Co', 25, null,
      'monthly', v_one_back, v_next + 30, current_date);
    update public.expense_recurrences set active = false where id = v_stop_end;
    begin
      update public.expenses set expense_date = v_next + 10
       where recurrence_id = v_stop_end and expense_date = v_this;
      v_stop_in := '00000';
    exception when others then
      v_stop_in := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_next + 40
       where recurrence_id = v_stop_end and expense_date = v_next + 10;
      v_stop_out := '00000';
      v_stop_msg := null;
    exception when others then
      v_stop_out := SQLSTATE;
      v_stop_msg := SQLERRM;
    end;
    perform set_config('replay.next_due_rule', v_live::text, true);
    insert into replay_expenses values ('entry-date-before-next-due', jsonb_build_object(
      'state', '00000',
      'rule_next_is_next_month', (select r.next_due_date = v_next from public.expense_recurrences r where r.id = v_live),
      'on_next_state', v_on_next,
      'on_next_message', regexp_replace(v_on_msg, '[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}', '<date>'),
      'on_next_message_date_is_next', position(to_char(v_next, 'Mon FMDD, YYYY') in v_on_msg) > 0,
      'after_next_state', v_after,
      'day_before_state', v_eve,
      'before_first_date_state', v_pre_start,
      'taken_slot_state', v_taken,
      'same_date_state', v_same_date,
      'past_last_date_state', v_past_end,
      'past_last_date_message', regexp_replace(v_past_msg, '[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}', '<date>'),
      'stopped_rule_state', v_stop_move,
      'ended_rule_state', v_end_move,
      'ended_rule_message', regexp_replace(v_end_msg, '[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}', '<date>'),
      'ended_rule_message_date_is_end', position(to_char(v_this, 'Mon FMDD, YYYY') in v_end_msg) > 0,
      'ended_earlier_state', v_end_early,
      'stopped_end_within_state', v_stop_in,
      'stopped_end_after_state', v_stop_out,
      'stopped_end_after_message_date_is_end', position(to_char(v_next + 30, 'Mon FMDD, YYYY') in v_stop_msg) > 0,
      'entries', (select count(*) from public.expenses e where e.recurrence_id = v_live),
      'entries_on_or_after_next', (select count(*) from public.expenses e
                                    where e.recurrence_id = v_live and e.expense_date >= v_next)));
  exception when others then
    insert into replay_expenses values ('entry-date-before-next-due', jsonb_build_object(
      'state', SQLSTATE, 'rule_next_is_next_month', null, 'on_next_state', null, 'on_next_message', null,
      'on_next_message_date_is_next', null, 'after_next_state', null, 'day_before_state', null,
      'before_first_date_state', null, 'taken_slot_state', null, 'same_date_state', null,
      'past_last_date_state', null, 'past_last_date_message', null, 'stopped_rule_state', null,
      'ended_rule_state', null, 'ended_rule_message', null, 'ended_rule_message_date_is_end', null,
      'ended_earlier_state', null, 'stopped_end_within_state', null, 'stopped_end_after_state', null,
      'stopped_end_after_message_date_is_end', null,
      'entries', null, 'entries_on_or_after_next', null));
  end;
end
$$;

do $$
declare
  v_pa11       constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_one_back   date := date_trunc('month', current_date - interval '1 month')::date;
  v_this       date := date_trunc('month', current_date)::date;
  v_next       date := date_trunc('month', current_date + interval '1 month')::date;
  v_moved_rule uuid;
  v_early_rule uuid;
  v_moved      text;
  v_between    text;
  v_btw_msg    text;
  v_on_entry   text;
  v_deleted    text;
  v_early      text;
  v_early_msg  text;
begin
  -- rule-last-date-after-moved-entry: a monthly rule from two months back
  -- has added this month's entry, which the owner moves to the day before the
  -- next due date (M allows it). A last date between this month's occurrence
  -- and that entry is refused (22023, M7's words with the entry's date); the
  -- entry's own date is not. Soft-deleting the entry does not free the
  -- earlier last date. A second rule whose entry moved earlier still refuses
  -- a last date before this month's occurrence, with the occurrence's date.
  begin
    v_moved_rule := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Moved Entry Co', 25, null,
      'monthly', v_two_back, null, current_date);
    begin
      update public.expenses set expense_date = v_next - 1
       where recurrence_id = v_moved_rule and expense_date = v_this;
      v_moved := '00000';
    exception when others then
      v_moved := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = v_next - 2 where id = v_moved_rule;
      v_between := '00000';
      v_btw_msg := null;
    exception when others then
      v_between := SQLSTATE;
      v_btw_msg := SQLERRM;
    end;
    begin
      update public.expense_recurrences set end_date = v_next - 1 where id = v_moved_rule;
      v_on_entry := '00000';
    exception when others then
      v_on_entry := SQLSTATE;
    end;
    update public.expenses set status = 'inactive'
     where recurrence_id = v_moved_rule and expense_date = v_next - 1;
    begin
      update public.expense_recurrences set end_date = v_next - 2 where id = v_moved_rule;
      v_deleted := '00000';
    exception when others then
      v_deleted := SQLSTATE;
    end;
    v_early_rule := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Early Entry Co', 25, null,
      'monthly', v_two_back, null, current_date);
    update public.expenses set expense_date = v_one_back + 10
     where recurrence_id = v_early_rule and expense_date = v_this;
    begin
      update public.expense_recurrences set end_date = v_this - 1 where id = v_early_rule;
      v_early := '00000';
      v_early_msg := null;
    exception when others then
      v_early := SQLSTATE;
      v_early_msg := SQLERRM;
    end;
    insert into replay_expenses values ('rule-last-date-after-moved-entry', jsonb_build_object(
      'state', '00000',
      'moved_state', v_moved,
      'between_state', v_between,
      'between_message', regexp_replace(v_btw_msg, '[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}', '<date>'),
      'between_message_date_is_entry', position(to_char(v_next - 1, 'Mon FMDD, YYYY') in v_btw_msg) > 0,
      'on_entry_state', v_on_entry,
      'deleted_entry_state', v_deleted,
      'earlier_entry_state', v_early,
      'earlier_message_date_is_occurrence', position(to_char(v_this, 'Mon FMDD, YYYY') in v_early_msg) > 0,
      'end_date_is_entry', (select r.end_date = v_next - 1 from public.expense_recurrences r where r.id = v_moved_rule)));
  exception when others then
    insert into replay_expenses values ('rule-last-date-after-moved-entry', jsonb_build_object(
      'state', SQLSTATE, 'moved_state', null, 'between_state', null, 'between_message', null,
      'between_message_date_is_entry', null, 'on_entry_state', null, 'deleted_entry_state', null,
      'earlier_entry_state', null, 'earlier_message_date_is_occurrence', null, 'end_date_is_entry', null));
  end;
end
$$;

reset role;

-- M8, as postgres (as a privileged write runs).
do $$
declare
  v_owner     uuid := current_setting('replay.owner_a')::uuid;
  v_pa11      constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_two_back  date := date_trunc('month', current_date - interval '2 months')::date;
  v_next      date := date_trunc('month', current_date + interval '1 month')::date;
  v_live      uuid := nullif(current_setting('replay.next_due_rule', true), '')::uuid;
  v_late      uuid;
  v_move      text;
  v_insert    text;
  v_edit      text;
  v_later     text;
  v_back      text;
begin
  -- entry-date-privileged: the refusal holds for every role, postgres
  -- included. A privileged insert past the next due date is not a date
  -- change and goes through (the generator inserts there); that entry then
  -- takes an edit that keeps its date, is refused a later date, and may move
  -- back before the next due date.
  begin
    begin
      update public.expenses set expense_date = v_next
       where recurrence_id = v_live and expense_date = v_two_back;
      v_move := '00000';
    exception when others then
      v_move := SQLSTATE;
    end;
    begin
      insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, recurrence_id)
      values (v_owner, v_pa11, null, 'utilities', 25, v_next + 40, v_live)
      returning id into v_late;
      v_insert := '00000';
    exception when others then
      v_insert := SQLSTATE;
    end;
    begin
      update public.expenses set amount = 28 where id = v_late;
      v_edit := '00000';
    exception when others then
      v_edit := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_next + 41 where id = v_late;
      v_later := '00000';
    exception when others then
      v_later := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = v_next - 2 where id = v_late;
      v_back := '00000';
    exception when others then
      v_back := SQLSTATE;
    end;
    insert into replay_expenses values ('entry-date-privileged', jsonb_build_object(
      'state', '00000', 'move_state', v_move, 'insert_state', v_insert, 'same_date_state', v_edit,
      'later_state', v_later, 'back_state', v_back));
  exception when others then
    insert into replay_expenses values ('entry-date-privileged', jsonb_build_object(
      'state', SQLSTATE, 'move_state', null, 'insert_state', null, 'same_date_state', null,
      'later_state', null, 'back_state', null));
  end;
end
$$;

-- -----------------------------------------------------------------------------
-- M9 _expense_recurrence_bounds.sql, as owner A: the date limits the RPC hands
-- the form, against the refusals the triggers make
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner_a    constant text := current_setting('replay.owner_a');
  v_owner_b    constant text := current_setting('replay.owner_b');
  v_pa11       constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_two_back   date := date_trunc('month', current_date - interval '2 months')::date;
  v_one_back   date := date_trunc('month', current_date - interval '1 month')::date;
  v_this       date := date_trunc('month', current_date)::date;
  v_next       date := date_trunc('month', current_date + interval '1 month')::date;
  v_running    uuid;
  v_stop_end   uuid;
  v_stop_open  uuid;
  v_ended      uuid;
  v_future     uuid;
  v_run        jsonb;
  v_moved      jsonb;
  v_last       jsonb;
  v_open       jsonb;
  v_end        jsonb;
  v_fut        jsonb;
  v_missing    jsonb;
  v_other      jsonb;
  v_at_bound   text;
  v_past_bound text;
  v_end_before text;
  v_end_on     text;
  v_no_auth    text;
  v_no_auth_msg text;
begin
  -- recurrence-bounds: get_expense_recurrence_bounds reads the helpers the
  -- triggers read, so its limits are the refusals'. A running monthly rule
  -- from two months back (this month's entry added, next due next month's
  -- first): entry_bound next_entry, entry_latest_date the day before the next
  -- due date, entry_bound_date the next due date, latest_entry_date this
  -- month's occurrence. An entry moved to entry_latest_date is accepted and
  -- one day later refused (22023); latest_entry_date then reads the moved
  -- date, a last date the day before it is refused (22023) and on it is
  -- accepted. A stopped rule with a last date bounds by it (last_date); a
  -- stopped rule without one bounds nothing (nulls); an ended rule bounds by
  -- its last date; a rule that has added nothing has no latest_entry_date.
  -- Another owner's rule and a missing id answer null; no session is refused
  -- (42501, 'Access denied').
  begin
    v_running := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounds Running Co', 25, null,
      'monthly', v_two_back, null, current_date);
    v_run := public.get_expense_recurrence_bounds(v_running);
    begin
      update public.expenses set expense_date = (v_run->>'entry_latest_date')::date
       where recurrence_id = v_running and expense_date = v_this;
      v_at_bound := '00000';
    exception when others then
      v_at_bound := SQLSTATE;
    end;
    begin
      update public.expenses set expense_date = (v_run->>'entry_latest_date')::date + 1
       where recurrence_id = v_running and expense_date = (v_run->>'entry_latest_date')::date;
      v_past_bound := '00000';
    exception when others then
      v_past_bound := SQLSTATE;
    end;
    v_moved := public.get_expense_recurrence_bounds(v_running);
    begin
      update public.expense_recurrences set end_date = (v_moved->>'latest_entry_date')::date - 1
       where id = v_running;
      v_end_before := '00000';
    exception when others then
      v_end_before := SQLSTATE;
    end;
    begin
      update public.expense_recurrences set end_date = (v_moved->>'latest_entry_date')::date
       where id = v_running;
      v_end_on := '00000';
    exception when others then
      v_end_on := SQLSTATE;
    end;

    v_stop_end := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounds Stopped End Co', 25, null,
      'monthly', v_one_back, v_next + 60, current_date);
    update public.expense_recurrences set active = false where id = v_stop_end;
    v_last := public.get_expense_recurrence_bounds(v_stop_end);

    v_stop_open := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounds Stopped Open Co', 25, null,
      'monthly', v_one_back, null, current_date);
    update public.expense_recurrences set active = false where id = v_stop_open;
    v_open := public.get_expense_recurrence_bounds(v_stop_open);

    v_ended := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounds Ended Co', 25, null,
      'monthly', v_one_back, v_this, current_date);
    v_end := public.get_expense_recurrence_bounds(v_ended);

    v_future := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Bounds Future Co', 25, null,
      'monthly', v_next, null, current_date);
    v_fut := public.get_expense_recurrence_bounds(v_future);

    v_missing := public.get_expense_recurrence_bounds('e4000000-0000-4000-8008-00000000f999');

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
    v_other := public.get_expense_recurrence_bounds(v_stop_end);
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
    begin
      perform public.get_expense_recurrence_bounds(v_stop_end);
      v_no_auth := '00000';
      v_no_auth_msg := null;
    exception when others then
      v_no_auth := SQLSTATE;
      v_no_auth_msg := SQLERRM;
    end;
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);

    insert into replay_expenses values ('recurrence-bounds', jsonb_build_object(
      'state', '00000',
      'keys', (select string_agg(k, ',' order by k) from jsonb_object_keys(v_run) k),
      'running_bound', v_run->>'entry_bound',
      'running_latest_is_eve', (v_run->>'entry_latest_date')::date = v_next - 1,
      'running_bound_date_is_next', (v_run->>'entry_bound_date')::date = v_next,
      'running_latest_entry_is_occurrence', (v_run->>'latest_entry_date')::date = v_this,
      'entry_at_bound_state', v_at_bound,
      'entry_past_bound_state', v_past_bound,
      'moved_latest_entry_is_moved', (v_moved->>'latest_entry_date')::date = v_next - 1,
      'end_before_latest_state', v_end_before,
      'end_on_latest_state', v_end_on,
      'stopped_end_bound', v_last->>'entry_bound',
      'stopped_end_latest_is_end', (v_last->>'entry_latest_date')::date = v_next + 60,
      'stopped_end_bound_date_is_end', (v_last->>'entry_bound_date')::date = v_next + 60,
      'stopped_open_bound', jsonb_typeof(v_open->'entry_bound'),
      'stopped_open_latest', jsonb_typeof(v_open->'entry_latest_date'),
      'stopped_open_bound_date', jsonb_typeof(v_open->'entry_bound_date'),
      'stopped_open_latest_entry_is_occurrence', (v_open->>'latest_entry_date')::date = v_this,
      'ended_bound', v_end->>'entry_bound',
      'ended_latest_is_end', (v_end->>'entry_latest_date')::date = v_this,
      'ended_bound_date_is_end', (v_end->>'entry_bound_date')::date = v_this,
      'future_bound', v_fut->>'entry_bound',
      'future_latest_is_eve', (v_fut->>'entry_latest_date')::date = v_next - 1,
      'future_latest_entry', jsonb_typeof(v_fut->'latest_entry_date'),
      'missing_is_null', v_missing is null,
      'other_owner_is_null', v_other is null,
      'no_auth_state', v_no_auth,
      'no_auth_message', v_no_auth_msg));
  exception when others then
    insert into replay_expenses values ('recurrence-bounds', jsonb_build_object(
      'state', SQLSTATE, 'keys', null, 'running_bound', null, 'running_latest_is_eve', null,
      'running_bound_date_is_next', null, 'running_latest_entry_is_occurrence', null,
      'entry_at_bound_state', null, 'entry_past_bound_state', null, 'moved_latest_entry_is_moved', null,
      'end_before_latest_state', null, 'end_on_latest_state', null, 'stopped_end_bound', null,
      'stopped_end_latest_is_end', null, 'stopped_end_bound_date_is_end', null,
      'stopped_open_bound', null, 'stopped_open_latest', null, 'stopped_open_bound_date', null,
      'stopped_open_latest_entry_is_occurrence', null, 'ended_bound', null, 'ended_latest_is_end', null,
      'ended_bound_date_is_end', null, 'future_bound', null, 'future_latest_is_eve', null,
      'future_latest_entry', null, 'missing_is_null', null, 'other_owner_is_null', null,
      'no_auth_state', null, 'no_auth_message', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- M10 _expense_refusal_hints.sql, as owner A: each date refusal carries the
-- HINT the app reads (a token, then the refused date as YYYY-MM-DD)
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_pa11     constant uuid := 'e4000000-0000-4000-8001-00000000a011';
  v_one_back date := date_trunc('month', current_date - interval '1 month')::date;
  v_this     date := date_trunc('month', current_date)::date;
  v_next     date := date_trunc('month', current_date + interval '1 month')::date;
  v_running  uuid;
  v_ended    uuid;
  v_cap      text;
  v_order    text;
  v_on_next  text;
  v_past_end text;
  v_last     text;
  v_hint     text;
begin
  -- refusal-hints: the RPC's two refusals name their token only; the entry
  -- check's two name the running rule's next due date and the rule's last
  -- date; the rule check's names the latest entry the rule has added. Each
  -- is read with GET STACKED DIAGNOSTICS, as PostgREST reads it.
  begin
    begin
      perform public.create_expense_recurrence(v_pa11, null, 'utilities', 'Hint Cap Co', 25, null,
        'monthly', (current_date - interval '13 months')::date, null, current_date);
      v_cap := 'none';
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_cap := SQLSTATE || ' ' || v_hint;
    end;
    begin
      perform public.create_expense_recurrence(v_pa11, null, 'utilities', 'Hint Order Co', 25, null,
        'monthly', v_this, v_one_back, current_date);
      v_order := 'none';
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_order := SQLSTATE || ' ' || v_hint;
    end;
    v_running := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Hint Running Co', 25, null,
      'monthly', v_one_back, null, current_date);
    begin
      update public.expenses set expense_date = v_next
       where recurrence_id = v_running and expense_date = v_this;
      v_on_next := 'none';
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_on_next := SQLSTATE || ' ' || v_hint;
    end;
    begin
      update public.expense_recurrences set end_date = v_this - 1 where id = v_running;
      v_last := 'none';
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_last := SQLSTATE || ' ' || v_hint;
    end;
    v_ended := public.create_expense_recurrence(v_pa11, null, 'utilities', 'Hint Ended Co', 25, null,
      'monthly', v_one_back, v_this, current_date);
    begin
      update public.expenses set expense_date = v_this + 1
       where recurrence_id = v_ended and expense_date = v_this;
      v_past_end := 'none';
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint;
      v_past_end := SQLSTATE || ' ' || v_hint;
    end;
    insert into replay_expenses values ('refusal-hints', jsonb_build_object(
      'state', '00000',
      'first_date_cap', v_cap,
      'last_date_order', v_order,
      'entry_on_next_is_next',
        v_on_next = '22023 expense_entry_not_before_next_entry:' || to_char(v_next, 'YYYY-MM-DD'),
      'entry_past_end_is_end',
        v_past_end = '22023 expense_entry_after_last_date:' || to_char(v_this, 'YYYY-MM-DD'),
      'last_date_before_entry_is_entry',
        v_last = '22023 expense_recurrence_last_date_before_entry:' || to_char(v_this, 'YYYY-MM-DD')));
  exception when others then
    insert into replay_expenses values ('refusal-hints', jsonb_build_object(
      'state', SQLSTATE, 'first_date_cap', null, 'last_date_order', null,
      'entry_on_next_is_next', null, 'entry_past_end_is_end', null,
      'last_date_before_entry_is_entry', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- M11 _storage_cleanup_queue.sql (seed, as postgres): a request with a
-- document, an expense with a receipt and a photo; documents and photos to
-- delete one by one; a document to keep; rows naming owner B's objects,
-- objects with no recorded owner and a path with no object.
-- -----------------------------------------------------------------------------
-- Ids: request ...8004-...c1, expense ...8005-...c1, documents ...8007-...c1
-- to cd, photos ...8009-...c1 to c5, lease ...8006-...c1. Every path is
-- unique to its case, so each payload counts only its own queue rows.
--
-- A path is queued only when its object exists and the deleting actor owns
-- it (or the actor is the server), so every object a case expects queued is
-- inserted here with its owner set as Storage sets it on an upload (owner and
-- owner_id, the uploader). The cases that must queue nothing name owner B's
-- objects, an object with no recorded owner, or no object at all.
do $$
declare
  v_owner uuid := current_setting('replay.owner_a')::uuid;
  v_pa1   constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_ua2   constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_ua1   constant uuid := 'e4000000-0000-4000-8002-00000000a001';
  v_ta    constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra   constant uuid := 'e4000000-0000-4000-8004-00000000a001';
  v_mrc   constant uuid := 'e4000000-0000-4000-8004-0000000000c1';
  v_ec    constant uuid := 'e4000000-0000-4000-8005-0000000000c1';
  v_owner_b uuid := current_setting('replay.owner_b')::uuid;
  v_pb    constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_mrb   constant uuid := 'e4000000-0000-4000-8004-00000000b001';
begin
  insert into public.maintenance_requests (id, owner_user_id, unit_id, tenant_id, title, description)
  values (v_mrc, v_owner, v_ua1, v_ta, 'Storage queue', 'A request with files');
  insert into public.expenses (id, maintenance_request_id, amount, expense_date, vendor_name)
  values (v_ec, v_mrc, 20, current_date - 5, 'Queue Co');
  insert into public.documents (id, entity_type, entity_id, owner_user_id, document_type, file_path, storage_url, title)
  values
    ('e4000000-0000-4000-8007-0000000000c1', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/storage-q1.pdf', 'property/' || v_pa1 || '/storage-q1.pdf', 'Queue one'),
    ('e4000000-0000-4000-8007-0000000000c2', 'maintenance_request', v_mrc, v_owner, 'receipt',
     'maintenance_request/' || v_mrc || '/quote.pdf', 'maintenance_request/' || v_mrc || '/quote.pdf', 'Quote'),
    ('e4000000-0000-4000-8007-0000000000c3', 'expense', v_ec, v_owner, 'receipt',
     'expense/' || v_ec || '/receipt.pdf', 'expense/' || v_ec || '/receipt.pdf', 'Receipt'),
    ('e4000000-0000-4000-8007-0000000000c4', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/storage-keep.pdf', 'property/' || v_pa1 || '/storage-keep.pdf', 'Kept'),
    ('e4000000-0000-4000-8007-0000000000c5', 'property', v_pa1, v_owner, 'receipt',
     '', '', 'No path'),
    ('e4000000-0000-4000-8007-0000000000c6', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/storage-rollback.pdf', 'property/' || v_pa1 || '/storage-rollback.pdf', 'Rolled back');
  insert into public.maintenance_request_photos (id, maintenance_request_id, storage_path, file_name, mime_type, uploaded_by)
  values
    ('e4000000-0000-4000-8009-0000000000c1', v_mrc, v_mrc || '/leak.jpg', 'leak.jpg', 'image/jpeg', v_owner),
    ('e4000000-0000-4000-8009-0000000000c2', v_mra, v_mra || '/storage-single.jpg', 'single.jpg', 'image/jpeg', v_owner),
    ('e4000000-0000-4000-8009-0000000000c3', v_mra, v_mra || '/storage-live.jpg', 'live.jpg', 'image/jpeg', v_owner);
  -- Rows naming objects owned by another account, or with no recorded owner,
  -- or with no object (the cases ownership and existence decide).
  insert into public.documents (id, entity_type, entity_id, owner_user_id, document_type, file_path, storage_url, title)
  values
    -- Owner A's row naming owner B's object.
    ('e4000000-0000-4000-8007-0000000000c7', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pb || '/b-private.pdf', 'property/' || v_pb || '/b-private.pdf', 'Not mine'),
    -- A server-written row (no owner) naming owner B's object.
    ('e4000000-0000-4000-8007-0000000000c8', 'property', v_pa1, null, 'receipt',
     'property/' || v_pb || '/b-legacy.pdf', 'property/' || v_pb || '/b-legacy.pdf', 'Legacy'),
    -- Objects with no owner recorded: one under A's property, one under B's.
    ('e4000000-0000-4000-8007-0000000000c9', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/a-ownerless.pdf', 'property/' || v_pa1 || '/a-ownerless.pdf', 'Ownerless A'),
    ('e4000000-0000-4000-8007-0000000000ca', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pb || '/b-ownerless.pdf', 'property/' || v_pb || '/b-ownerless.pdf', 'Ownerless B'),
    -- An object with owner_id alone (owner NULL), A's.
    ('e4000000-0000-4000-8007-0000000000cb', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/a-owner-id.pdf', 'property/' || v_pa1 || '/a-owner-id.pdf', 'Owner id only'),
    -- An ownerless object whose path does not parse (storage_object_owner raises).
    ('e4000000-0000-4000-8007-0000000000cc', 'property', v_pa1, v_owner, 'receipt',
     'property/not-a-uuid/odd.pdf', 'property/not-a-uuid/odd.pdf', 'Odd path'),
    -- A row whose object does not exist.
    ('e4000000-0000-4000-8007-0000000000cd', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pa1 || '/storage-missing.pdf', 'property/' || v_pa1 || '/storage-missing.pdf', 'Missing'),
    -- Server-written rows (no owner) naming objects with no owner recorded:
    -- one under B's property (M14: queued with B, derived from the path), one
    -- whose path does not parse (queued, owner unknown).
    ('e4000000-0000-4000-8007-0000000000ce', 'property', v_pa1, null, 'receipt',
     'property/' || v_pb || '/b-server-ownerless.pdf', 'property/' || v_pb || '/b-server-ownerless.pdf', 'Server ownerless'),
    ('e4000000-0000-4000-8007-0000000000cf', 'property', v_pa1, null, 'receipt',
     'property/not-a-uuid/server-odd.pdf', 'property/not-a-uuid/server-odd.pdf', 'Server odd path');
  insert into public.maintenance_request_photos (id, maintenance_request_id, storage_path, file_name, mime_type, uploaded_by)
  values
    -- On A's request, naming owner B's object: deleted by A, then by a server session.
    ('e4000000-0000-4000-8009-0000000000c4', v_mra, v_mrb || '/b-photo.jpg', 'b.jpg', 'image/jpeg', v_owner),
    ('e4000000-0000-4000-8009-0000000000c5', v_mra, v_mrb || '/b-server.jpg', 'b2.jpg', 'image/jpeg', v_owner);

  -- The objects, as Storage records an upload (owner and owner_id the uploader).
  insert into storage.objects (bucket_id, name, owner, owner_id)
  values
    ('tenant-documents', 'property/' || v_pa1 || '/storage-q1.pdf', v_owner, v_owner::text),
    ('tenant-documents', 'maintenance_request/' || v_mrc || '/quote.pdf', v_owner, v_owner::text),
    ('tenant-documents', 'expense/' || v_ec || '/receipt.pdf', v_owner, v_owner::text),
    ('tenant-documents', 'property/' || v_pa1 || '/storage-rollback.pdf', v_owner, v_owner::text),
    ('tenant-documents', 'property/' || v_pb || '/b-private.pdf', v_owner_b, v_owner_b::text),
    ('tenant-documents', 'property/' || v_pb || '/b-legacy.pdf', v_owner_b, v_owner_b::text),
    ('tenant-documents', 'property/' || v_pa1 || '/a-ownerless.pdf', null, null),
    ('tenant-documents', 'property/' || v_pb || '/b-ownerless.pdf', null, null),
    ('tenant-documents', 'property/' || v_pa1 || '/a-owner-id.pdf', null, v_owner::text),
    ('tenant-documents', 'property/not-a-uuid/odd.pdf', null, null),
    ('tenant-documents', 'property/' || v_pb || '/b-server-ownerless.pdf', null, null),
    ('tenant-documents', 'property/not-a-uuid/server-odd.pdf', null, null),
    ('maintenance-photos', v_mrc || '/leak.jpg', v_owner, v_owner::text),
    ('maintenance-photos', v_mra || '/storage-single.jpg', v_owner, v_owner::text),
    ('maintenance-photos', v_mrb || '/b-photo.jpg', v_owner_b, v_owner_b::text),
    ('maintenance-photos', v_mrb || '/b-server.jpg', v_owner_b, v_owner_b::text);

  -- A draft lease naming its signed copy (claim keeps a path a lease names).
  insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                             rent_amount, security_deposit, lease_status, signed_document_path)
  values ('e4000000-0000-4000-8006-0000000000c1', v_owner, v_ua2, v_ta, current_date + 400, current_date + 765,
          1000, 1000, 'draft', 'lease/e4000000-0000-4000-8006-0000000000c1/signed-lease.pdf');
end
$$;

-- -----------------------------------------------------------------------------
-- M11, as owner A: the deletes the app makes. Each records its SQLSTATE and
-- row count; the queue is read as postgres below (no client role can).
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_rows bigint;
  v_rolled_back boolean := false;
begin
  -- One document.
  begin
    delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000c1';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_doc', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_doc', SQLSTATE || ':0', true);
  end;

  -- A document with a blank path: deleted, and nothing queued (no object has
  -- a blank name, and a blank path would break the queue's CHECK).
  begin
    delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000c5';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_blank', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_blank', SQLSTATE || ':0', true);
  end;

  -- One photo.
  begin
    delete from public.maintenance_request_photos where id = 'e4000000-0000-4000-8009-0000000000c2';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_photo', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_photo', SQLSTATE || ':0', true);
  end;

  -- The request: one statement. Its photo and expense cascade; its document
  -- and the expense's receipt go with them.
  begin
    delete from public.maintenance_requests where id = 'e4000000-0000-4000-8004-0000000000c1';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_request', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_request', SQLSTATE || ':0', true);
  end;

  -- Rows naming owner B's objects (a document, a photo on A's own request),
  -- objects with no recorded owner, owner_id alone, a path that does not
  -- parse, and a row with no object: each delete succeeds; ownership and
  -- existence decide what is queued.
  begin
    delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000c7';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_cross_doc', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_cross_doc', SQLSTATE || ':0', true);
  end;
  begin
    delete from public.maintenance_request_photos where id = 'e4000000-0000-4000-8009-0000000000c4';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_cross_photo', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_cross_photo', SQLSTATE || ':0', true);
  end;
  begin
    delete from public.documents
    where id in ('e4000000-0000-4000-8007-0000000000c9', 'e4000000-0000-4000-8007-0000000000ca',
                 'e4000000-0000-4000-8007-0000000000cb', 'e4000000-0000-4000-8007-0000000000cc');
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_ownerless', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_ownerless', SQLSTATE || ':0', true);
  end;
  begin
    delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000cd';
    get diagnostics v_rows = row_count;
    perform set_config('replay.sq_missing', '00000:' || v_rows, true);
  exception when others then
    perform set_config('replay.sq_missing', SQLSTATE || ':0', true);
  end;

  -- A delete rolled back (its subtransaction raises after it): nothing queued.
  begin
    delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000c6';
    raise exception 'roll the delete back' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    v_rolled_back := true;
  end;
  perform set_config('replay.sq_rollback', v_rolled_back::text, true);
end
$$;

reset role;

-- A server session (no user: cron, the service role, postgres): its photo
-- delete is trusted whoever owns the object, and so is the delete of a
-- server-written document (owner_user_id NULL).
select set_config('request.jwt.claims', '', true) as ignored \gset

do $$
declare
  v_rows bigint;
  v_actor uuid := (select auth.uid());
begin
  delete from public.maintenance_request_photos where id = 'e4000000-0000-4000-8009-0000000000c5';
  get diagnostics v_rows = row_count;
  perform set_config('replay.sq_server_photo', v_rows::text, true);
  delete from public.documents where id = 'e4000000-0000-4000-8007-0000000000c8';
  get diagnostics v_rows = row_count;
  perform set_config('replay.sq_server_doc', v_rows::text, true);
  perform set_config('replay.sq_server_actor_null', (v_actor is null)::text, true);
  -- M14: the owner of an object with none recorded, for a server actor.
  delete from public.documents
  where id in ('e4000000-0000-4000-8007-0000000000ce', 'e4000000-0000-4000-8007-0000000000cf');
  get diagnostics v_rows = row_count;
  perform set_config('replay.sq_server_ownerless', v_rows::text, true);
end
$$;

do $$
declare
  v_pa1  constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pb   constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_mrb  constant uuid := 'e4000000-0000-4000-8004-00000000b001';
  v_mra  constant uuid := 'e4000000-0000-4000-8004-00000000a001';
  v_mrc  constant uuid := 'e4000000-0000-4000-8004-0000000000c1';
  v_ec   constant uuid := 'e4000000-0000-4000-8005-0000000000c1';
  v_doc  text := current_setting('replay.sq_doc', true);
  v_bl   text := current_setting('replay.sq_blank', true);
  v_ph   text := current_setting('replay.sq_photo', true);
  v_rq   text := current_setting('replay.sq_request', true);
begin
  insert into replay_expenses values ('storage-queue-document-delete', jsonb_build_object(
    'state', split_part(v_doc, ':', 1),
    'deleted', split_part(v_doc, ':', 2)::bigint,
    'queued', (select count(*) from public.storage_object_deletions q
               where q.bucket_id = 'tenant-documents'
                 and q.object_path = 'property/' || v_pa1 || '/storage-q1.pdf'
                 and q.attempts = 0 and q.last_attempt_at is null)));

  insert into replay_expenses values ('storage-queue-blank-path', jsonb_build_object(
    'state', split_part(v_bl, ':', 1),
    'deleted', split_part(v_bl, ':', 2)::bigint));

  insert into replay_expenses values ('storage-queue-photo-delete', jsonb_build_object(
    'state', split_part(v_ph, ':', 1),
    'deleted', split_part(v_ph, ':', 2)::bigint,
    'queued', (select count(*) from public.storage_object_deletions q
               where q.bucket_id = 'maintenance-photos'
                 and q.object_path = v_mra || '/storage-single.jpg')));

  insert into replay_expenses values ('storage-queue-request-delete', jsonb_build_object(
    'state', split_part(v_rq, ':', 1),
    'deleted', split_part(v_rq, ':', 2)::bigint,
    'expenses_left', (select count(*) from public.expenses e where e.id = v_ec),
    'photos_left', (select count(*) from public.maintenance_request_photos p
                    where p.maintenance_request_id = v_mrc),
    'documents_left', (select count(*) from public.documents d
                       where d.id in ('e4000000-0000-4000-8007-0000000000c2',
                                      'e4000000-0000-4000-8007-0000000000c3')),
    'queued_request_document', (select count(*) from public.storage_object_deletions q
      where q.bucket_id = 'tenant-documents'
        and q.object_path = 'maintenance_request/' || v_mrc || '/quote.pdf'),
    'queued_receipt', (select count(*) from public.storage_object_deletions q
      where q.bucket_id = 'tenant-documents'
        and q.object_path = 'expense/' || v_ec || '/receipt.pdf'),
    'queued_photo', (select count(*) from public.storage_object_deletions q
      where q.bucket_id = 'maintenance-photos'
        and q.object_path = v_mrc || '/leak.jpg'),
    'other_document_kept', exists (select 1 from public.documents d
                                   where d.id = 'e4000000-0000-4000-8007-0000000000c4')));

  insert into replay_expenses values ('storage-queue-cross-owner', jsonb_build_object(
    'document_state', split_part(current_setting('replay.sq_cross_doc', true), ':', 1),
    'document_deleted', split_part(current_setting('replay.sq_cross_doc', true), ':', 2)::bigint,
    'document_queued', (select count(*) from public.storage_object_deletions q
                        where q.object_path = 'property/' || v_pb || '/b-private.pdf'),
    'document_object_kept', exists (select 1 from storage.objects o
                                    where o.bucket_id = 'tenant-documents'
                                      and o.name = 'property/' || v_pb || '/b-private.pdf'),
    'photo_state', split_part(current_setting('replay.sq_cross_photo', true), ':', 1),
    'photo_deleted', split_part(current_setting('replay.sq_cross_photo', true), ':', 2)::bigint,
    'photo_queued', (select count(*) from public.storage_object_deletions q
                     where q.object_path = v_mrb || '/b-photo.jpg'),
    'photo_object_kept', exists (select 1 from storage.objects o
                                 where o.bucket_id = 'maintenance-photos'
                                   and o.name = v_mrb || '/b-photo.jpg')));

  insert into replay_expenses values ('storage-queue-server-actor', jsonb_build_object(
    'actor_is_null', current_setting('replay.sq_server_actor_null', true) = 'true',
    'photo_deleted', current_setting('replay.sq_server_photo', true)::bigint,
    'photo_queued', (select count(*) from public.storage_object_deletions q
                     where q.bucket_id = 'maintenance-photos' and q.object_path = v_mrb || '/b-server.jpg'),
    'document_deleted', current_setting('replay.sq_server_doc', true)::bigint,
    'document_queued', (select count(*) from public.storage_object_deletions q
                        where q.bucket_id = 'tenant-documents'
                          and q.object_path = 'property/' || v_pb || '/b-legacy.pdf')));

  insert into replay_expenses values ('storage-queue-ownerless', jsonb_build_object(
    'state', split_part(current_setting('replay.sq_ownerless', true), ':', 1),
    'deleted', split_part(current_setting('replay.sq_ownerless', true), ':', 2)::bigint,
    'path_owner_is_actor_queued', (select count(*) from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pa1 || '/a-ownerless.pdf'),
    'path_owner_is_other_queued', (select count(*) from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pb || '/b-ownerless.pdf'),
    'owner_id_is_actor_queued', (select count(*) from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pa1 || '/a-owner-id.pdf'),
    'unparseable_path_queued', (select count(*) from public.storage_object_deletions q
      where q.object_path = 'property/not-a-uuid/odd.pdf')));

  insert into replay_expenses values ('storage-queue-missing-object', jsonb_build_object(
    'state', split_part(current_setting('replay.sq_missing', true), ':', 1),
    'deleted', split_part(current_setting('replay.sq_missing', true), ':', 2)::bigint,
    'queued', (select count(*) from public.storage_object_deletions q
               where q.object_path = 'property/' || v_pa1 || '/storage-missing.pdf')));

  -- M14: the owner each queued row records (owner A's deletes, the server's).
  insert into replay_expenses values ('storage-queue-owner', jsonb_build_object(
    'user_document_owner_is_a', (select q.object_owner = current_setting('replay.owner_a')
      from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pa1 || '/storage-q1.pdf'),
    'user_photo_owner_is_a', (select q.object_owner = current_setting('replay.owner_a')
      from public.storage_object_deletions q
      where q.object_path = v_mra || '/storage-single.jpg'),
    'user_path_owner_is_a', (select q.object_owner = current_setting('replay.owner_a')
      from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pa1 || '/a-ownerless.pdf'),
    'user_owner_id_is_a', (select q.object_owner = current_setting('replay.owner_a')
      from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pa1 || '/a-owner-id.pdf'),
    'server_photo_owner_is_b', (select q.object_owner = current_setting('replay.owner_b')
      from public.storage_object_deletions q
      where q.object_path = v_mrb || '/b-server.jpg'),
    'server_document_owner_is_b', (select q.object_owner = current_setting('replay.owner_b')
      from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pb || '/b-legacy.pdf'),
    'server_ownerless_deleted', current_setting('replay.sq_server_ownerless', true)::bigint,
    'server_path_owner_is_b', (select q.object_owner = current_setting('replay.owner_b')
      from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pb || '/b-server-ownerless.pdf'),
    'server_unparseable_queued', (select count(*) from public.storage_object_deletions q
      where q.object_path = 'property/not-a-uuid/server-odd.pdf'),
    'server_unparseable_owner_is_null', (select q.object_owner is null
      from public.storage_object_deletions q
      where q.object_path = 'property/not-a-uuid/server-odd.pdf')));

  insert into replay_expenses values ('storage-queue-rolled-back', jsonb_build_object(
    'rolled_back', current_setting('replay.sq_rollback', true) = 'true',
    'object_exists', exists (select 1 from storage.objects o
                             where o.bucket_id = 'tenant-documents'
                               and o.name = 'property/' || v_pa1 || '/storage-rollback.pdf'),
    'document_kept', exists (select 1 from public.documents d
                             where d.id = 'e4000000-0000-4000-8007-0000000000c6'),
    'queued', (select count(*) from public.storage_object_deletions q
               where q.object_path = 'property/' || v_pa1 || '/storage-rollback.pdf')));
end
$$;

-- -----------------------------------------------------------------------------
-- M11, the claim and the settle (as storage-cleanup calls them, service_role)
-- -----------------------------------------------------------------------------
-- A clean queue holding: two paths to remove, and three a live row names
-- again (a document, a lease's signed copy, a photo), which the claim drops.
create temp table replay_storage_claims (round text, id bigint, bucket_id text, object_path text)
  on commit drop;
grant insert, select on replay_storage_claims to service_role;

do $$
declare
  v_pa1  constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_mra  constant uuid := 'e4000000-0000-4000-8004-00000000a001';
begin
  delete from public.storage_object_deletions;
  insert into public.storage_object_deletions (bucket_id, object_path)
  values
    ('tenant-documents', 'claim/one.pdf'),
    ('maintenance-photos', 'claim/two.jpg'),
    ('tenant-documents', 'property/' || v_pa1 || '/storage-keep.pdf'),
    ('tenant-documents', 'lease/e4000000-0000-4000-8006-0000000000c1/signed-lease.pdf'),
    ('maintenance-photos', v_mra || '/storage-live.jpg');
end
$$;

set local role service_role;

do $$
declare
  v_state text;
  v_limits jsonb := '{}'::jsonb;
  v_limit integer;
begin
  insert into replay_storage_claims
  select 'first', c.id, c.bucket_id, c.object_path
  from public.claim_storage_object_deletions(10) c;
  -- Claimed a moment ago: not taken again.
  insert into replay_storage_claims
  select 'backoff', c.id, c.bucket_id, c.object_path
  from public.claim_storage_object_deletions(10) c;
  foreach v_limit in array array[0, 1001] loop
    v_state := '00000';
    begin
      perform public.claim_storage_object_deletions(v_limit);
    exception when others then
      v_state := SQLSTATE;
    end;
    v_limits := v_limits || jsonb_build_object(v_limit::text, v_state);
  end loop;
  v_state := '00000';
  begin
    perform public.claim_storage_object_deletions(null);
  exception when others then
    v_state := SQLSTATE;
  end;
  v_limits := v_limits || jsonb_build_object('null', v_state);
  perform set_config('replay.sq_limits', v_limits::text, true);
end
$$;

reset role;

do $$
begin
  -- Both claimed rows are due again.
  update public.storage_object_deletions
  set last_attempt_at = now() - interval '10 minutes';
end
$$;

set local role service_role;

do $$
declare
  v_one bigint := (select id from public.storage_object_deletions where object_path = 'claim/one.pdf');
  v_two bigint := (select id from public.storage_object_deletions where object_path = 'claim/two.jpg');
  v_state text := '00000';
begin
  insert into replay_storage_claims
  select 'due', c.id, c.bucket_id, c.object_path
  from public.claim_storage_object_deletions(1) c;
  begin
    -- M14: the settle returns how many rows it parked (none at 1 attempt).
    perform set_config('replay.sq_settle_parked',
      public.settle_storage_object_deletions(array[v_one], array[v_two], 'boom')::text, true);
  exception when others then
    v_state := SQLSTATE;
  end;
  perform set_config('replay.sq_settle', v_state, true);
end
$$;

reset role;

do $$
declare
  v_limits jsonb := current_setting('replay.sq_limits', true)::jsonb;
  v_error text;
  v_blank text;
begin
  select last_error into v_error from public.storage_object_deletions where object_path = 'claim/two.jpg';
  perform public.settle_storage_object_deletions(null,
    array[(select id from public.storage_object_deletions where object_path = 'claim/two.jpg')], '   ');
  select last_error into v_blank from public.storage_object_deletions where object_path = 'claim/two.jpg';

  insert into replay_expenses values ('storage-claim', jsonb_build_object(
    'first_count', (select count(*) from replay_storage_claims where round = 'first'),
    'first_paths', (select string_agg(object_path, ',' order by object_path)
                    from replay_storage_claims where round = 'first'),
    'first_buckets_match', not exists (
      select 1 from replay_storage_claims r
      where r.round = 'first'
        and (r.object_path, r.bucket_id) not in (('claim/one.pdf', 'tenant-documents'),
                                                 ('claim/two.jpg', 'maintenance-photos'))),
    'live_paths_left', (select count(*) from public.storage_object_deletions q
                        where q.object_path not in ('claim/one.pdf', 'claim/two.jpg')),
    'backoff_count', (select count(*) from replay_storage_claims where round = 'backoff'),
    'due_count', (select count(*) from replay_storage_claims where round = 'due'),
    'due_path', (select string_agg(object_path, ',') from replay_storage_claims where round = 'due'),
    'limit_0', v_limits->>'0',
    'limit_1001', v_limits->>'1001',
    'limit_null', v_limits->>'null'));

  insert into replay_expenses values ('storage-settle', jsonb_build_object(
    'state', current_setting('replay.sq_settle', true),
    'done_gone', not exists (select 1 from public.storage_object_deletions where object_path = 'claim/one.pdf'),
    'failed_kept', exists (select 1 from public.storage_object_deletions where object_path = 'claim/two.jpg'),
    'failed_attempts', (select attempts from public.storage_object_deletions where object_path = 'claim/two.jpg'),
    'parked', current_setting('replay.sq_settle_parked', true)::integer,
    'failed_parked_at_is_null', (select parked_at is null from public.storage_object_deletions
                                 where object_path = 'claim/two.jpg'),
    'failed_error', v_error,
    'blank_error', v_blank));
end
$$;

-- -----------------------------------------------------------------------------
-- M11, the invoker (as pg_cron runs it; M16 sets its 5 s timeout). pg_net
-- only queues a request in
-- net.http_request_queue, which its worker reads after commit; this
-- transaction rolls back, so nothing is sent.
-- -----------------------------------------------------------------------------
do $$
declare
  v_url_seeded text := (select value from public.app_config where key = 'storage_cleanup.url');
  v_secret     text := (select value from public.app_config where key = 'storage_cleanup.secret');
  v_before     bigint;
  v_blank_url  bigint;
  v_set_url    bigint;
  v_empty      bigint;
  v_auth_ok    boolean;
begin
  -- The queue holds claim/two.jpg here.
  select count(*) into v_before from net.http_request_queue;
  perform public.invoke_storage_cleanup();
  select count(*) - v_before into v_blank_url from net.http_request_queue;

  update public.app_config set value = 'http://127.0.0.1:9/functions/v1/storage-cleanup'
  where key = 'storage_cleanup.url';
  select count(*) into v_before from net.http_request_queue;
  perform public.invoke_storage_cleanup();
  select count(*) - v_before into v_set_url from net.http_request_queue;
  select coalesce(bool_and(r.headers->>'Authorization' = 'Bearer ' || v_secret
                           and r.method = 'POST'
                           and r.url = 'http://127.0.0.1:9/functions/v1/storage-cleanup'
                           and r.timeout_milliseconds = 5000), false)
  into v_auth_ok
  from (select * from net.http_request_queue order by id desc limit 1) r;

  delete from public.storage_object_deletions;
  select count(*) into v_before from net.http_request_queue;
  perform public.invoke_storage_cleanup();
  select count(*) - v_before into v_empty from net.http_request_queue;

  insert into replay_expenses values ('storage-invoke', jsonb_build_object(
    'url_seeded_blank', v_url_seeded = '',
    'secret_is_64_hex', v_secret ~ '^[0-9a-f]{64}$',
    'blank_url_requests', v_blank_url,
    'set_url_requests', v_set_url,
    'request_is_bearer_post', v_auth_ok,
    'empty_queue_requests', v_empty));
end
$$;

-- -----------------------------------------------------------------------------
-- M14 _storage_cleanup_parking.sql, parking (as storage-cleanup calls the
-- claim and the settle, service_role). The settle that records a row's tenth
-- failure or a later one parks it; a claim never does, and since M16 a claim
-- counts no attempt either, so a run that dies between its claim and its
-- settle parks nothing and spends nothing.
-- -----------------------------------------------------------------------------
-- A clean queue holding: a row at 9 attempts (its next recorded failure is
-- its tenth), a row at 10 whose last claim was lost (never settled, not
-- parked), a row
-- parked earlier, a fresh row, and a parked row whose path a live document
-- names again (the sweep drops it all the same). All are due.
create temp table replay_storage_cap (round text, object_path text)
  on commit drop;
grant insert, select on replay_storage_cap to service_role;

do $$
declare
  v_pa1 constant uuid := 'e4000000-0000-4000-8001-00000000a001';
begin
  delete from public.storage_object_deletions;
  insert into public.storage_object_deletions (bucket_id, object_path, attempts, last_attempt_at, last_error, parked_at)
  values
    ('tenant-documents', 'cap/nine.pdf', 9, now() - interval '10 minutes', 'boom', null),
    ('tenant-documents', 'cap/lost.pdf', 10, now() - interval '10 minutes', 'boom', null),
    ('tenant-documents', 'cap/parked.pdf', 10, now() - interval '10 minutes', 'boom', now() - interval '1 day'),
    ('maintenance-photos', 'cap/fresh.jpg', 0, null, null, null),
    ('tenant-documents', 'property/' || v_pa1 || '/storage-keep.pdf', 10, now() - interval '10 minutes', 'boom',
     now() - interval '1 day');
end
$$;

set local role service_role;

-- The first run claims, removes nothing, and settles the tenth attempt and the
-- fresh row failed (twice for the tenth: a repeated settle parks nothing new);
-- the lost row's run dies before its settle.
do $$
declare
  v_nine  bigint;
  v_fresh bigint;
begin
  insert into replay_storage_cap
  select 'first', c.object_path from public.claim_storage_object_deletions(10) c;
  select id into v_nine from public.storage_object_deletions where object_path = 'cap/nine.pdf';
  select id into v_fresh from public.storage_object_deletions where object_path = 'cap/fresh.jpg';
  perform set_config('replay.sq_park_settle',
    public.settle_storage_object_deletions('{}', array[v_nine, v_fresh], 'boom')::text, true);
  perform set_config('replay.sq_park_resettle',
    public.settle_storage_object_deletions('{}', array[v_nine], 'boom')::text, true);
end
$$;

reset role;

do $$
begin
  -- Every row is due again: only the 5-minute rule is lifted.
  update public.storage_object_deletions
  set last_attempt_at = now() - interval '10 minutes';
end
$$;

set local role service_role;

do $$
begin
  insert into replay_storage_cap
  select 'second', c.object_path from public.claim_storage_object_deletions(10) c;
end
$$;

reset role;

insert into replay_expenses values ('storage-parking', jsonb_build_object(
  'claim_result', pg_get_function_result('public.claim_storage_object_deletions(integer)'::regprocedure),
  'settle_result', pg_get_function_result('public.settle_storage_object_deletions(bigint[],bigint[],text)'::regprocedure),
  'first_paths', (select string_agg(object_path, ',' order by object_path)
                  from replay_storage_cap where round = 'first'),
  'settle_parked', current_setting('replay.sq_park_settle', true)::integer,
  'resettle_parked', current_setting('replay.sq_park_resettle', true)::integer,
  'nine_attempts', (select attempts from public.storage_object_deletions where object_path = 'cap/nine.pdf'),
  'nine_parked', (select parked_at is not null from public.storage_object_deletions
                  where object_path = 'cap/nine.pdf'),
  'fresh_parked', (select parked_at is not null from public.storage_object_deletions
                   where object_path = 'cap/fresh.jpg'),
  'second_paths', (select string_agg(object_path, ',' order by object_path)
                   from replay_storage_cap where round = 'second'),
  'lost_attempts', (select attempts from public.storage_object_deletions where object_path = 'cap/lost.pdf'),
  'lost_parked', (select parked_at is not null from public.storage_object_deletions
                  where object_path = 'cap/lost.pdf'),
  'nine_second_claims', (select count(*) from replay_storage_cap
                         where round = 'second' and object_path = 'cap/nine.pdf'),
  'parked_claims', (select count(*) from replay_storage_cap where object_path = 'cap/parked.pdf'),
  'parked_kept', (select count(*) from public.storage_object_deletions
                  where parked_at is not null and last_error = 'boom'),
  'live_parked_left', (select count(*) from public.storage_object_deletions
                       where object_path like 'property/%/storage-keep.pdf')));

-- -----------------------------------------------------------------------------
-- M16, the claim's order (as storage-cleanup calls it, service_role). Two rows
-- with no recorded failure: the lower id was claimed 10 minutes ago and its
-- run ended before its settle; the higher id was never claimed. A claim of
-- one takes the row never claimed, so a row whose runs keep ending moves
-- behind the rows not yet tried.
-- -----------------------------------------------------------------------------
do $$
begin
  -- The parking case's unparked rows were claimed a moment ago (not due), so
  -- only these two are claimable.
  insert into public.storage_object_deletions (bucket_id, object_path, attempts, last_attempt_at)
  values
    ('tenant-documents', 'order/claimed-before.pdf', 0, now() - interval '10 minutes'),
    ('tenant-documents', 'order/never-claimed.pdf', 0, null);
end
$$;

set local role service_role;

do $$
begin
  insert into replay_storage_cap
  select 'order', c.object_path from public.claim_storage_object_deletions(1) c;
end
$$;

reset role;

do $$
begin
  insert into replay_expenses values ('storage-claim-order', jsonb_build_object(
    'claimed', (select string_agg(object_path, ',') from replay_storage_cap where round = 'order'),
    'attempts_after_claim', (select string_agg(q.attempts::text, ',' order by q.object_path)
                             from public.storage_object_deletions q
                             where q.object_path like 'order/%')));
  delete from public.storage_object_deletions where object_path like 'order/%';
end
$$;

-- -----------------------------------------------------------------------------
-- M14, the invoker over parked rows (as pg_cron runs it; nothing is sent, as
-- in M11's invoker case), then the retry a person makes: parked_at and
-- attempts cleared.
-- -----------------------------------------------------------------------------
do $$
declare
  v_before bigint;
  v_parked bigint;
  v_retry  bigint;
begin
  update public.app_config set value = 'http://127.0.0.1:9/functions/v1/storage-cleanup'
  where key = 'storage_cleanup.url';
  -- Only the two parked rows stay queued.
  delete from public.storage_object_deletions where parked_at is null;
  select count(*) into v_before from net.http_request_queue;
  perform public.invoke_storage_cleanup();
  select count(*) - v_before into v_parked from net.http_request_queue;

  update public.storage_object_deletions
  set parked_at = null, attempts = 0, last_error = null
  where object_path = 'cap/parked.pdf';
  select count(*) into v_before from net.http_request_queue;
  perform public.invoke_storage_cleanup();
  select count(*) - v_before into v_retry from net.http_request_queue;

  perform set_config('replay.sq_parked_requests', v_parked::text, true);
  perform set_config('replay.sq_retry_requests', v_retry::text, true);
end
$$;

set local role service_role;

do $$
begin
  insert into replay_storage_cap
  select 'retry', c.object_path from public.claim_storage_object_deletions(10) c;
end
$$;

reset role;

insert into replay_expenses values ('storage-invoke-parked', jsonb_build_object(
  'parked_queued', (select count(*) from public.storage_object_deletions where parked_at is not null),
  'parked_only_requests', current_setting('replay.sq_parked_requests', true)::integer,
  'retry_requests', current_setting('replay.sq_retry_requests', true)::integer,
  'retry_claimed', (select string_agg(object_path, ',' order by object_path)
                    from replay_storage_cap where round = 'retry'),
  'retry_attempts', (select attempts from public.storage_object_deletions
                     where object_path = 'cap/parked.pdf')));

-- -----------------------------------------------------------------------------
-- M14, the sweep by owner (as storage-cleanup calls the claim, service_role).
-- A live row keeps a queued path only when it belongs to the queued object's
-- owner; a queue row whose owner is unknown is kept by any live row, and a
-- live documents row with no owner (server written) keeps any path it names.
-- -----------------------------------------------------------------------------
-- Live rows naming queued paths: owner A's document, B's document and a
-- server-written document; A's two leases' signed copies; A's photo (on A's
-- request) and B's photo (on B's request). Every queued path is unique to
-- this case.
do $$
declare
  v_owner   uuid := current_setting('replay.owner_a')::uuid;
  v_owner_b uuid := current_setting('replay.owner_b')::uuid;
  v_pa1     constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pb      constant uuid := 'e4000000-0000-4000-8001-00000000b001';
  v_ua2     constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_ta      constant uuid := 'e4000000-0000-4000-8003-00000000a001';
  v_mra     constant uuid := 'e4000000-0000-4000-8004-00000000a001';
  v_mrb     constant uuid := 'e4000000-0000-4000-8004-00000000b001';
begin
  perform public.seed_default_document_categories(v_owner_b);
  insert into public.documents (id, entity_type, entity_id, owner_user_id, document_type, file_path, storage_url, title)
  values
    -- Owner A's row naming owner B's path (documents_update_owner allows it).
    ('e4000000-0000-4000-8007-0000000000d1', 'property', v_pa1, v_owner, 'receipt',
     'property/' || v_pb || '/b-taken.pdf', 'property/' || v_pb || '/b-taken.pdf', 'Taken'),
    -- Owner B's own row.
    ('e4000000-0000-4000-8007-0000000000d2', 'property', v_pb, v_owner_b, 'receipt',
     'property/' || v_pb || '/b-own.pdf', 'property/' || v_pb || '/b-own.pdf', 'Own'),
    -- Owner A's row naming a path queued with no owner.
    ('e4000000-0000-4000-8007-0000000000d3', 'property', v_pa1, v_owner, 'receipt',
     'owner/unknown.pdf', 'owner/unknown.pdf', 'Unknown owner'),
    -- A server-written row (no owner) naming owner B's queued path.
    ('e4000000-0000-4000-8007-0000000000d4', 'property', v_pa1, null, 'receipt',
     'owner/server-named.pdf', 'owner/server-named.pdf', 'Server named');
  -- A second draft lease of A's on the same unit (drafts never overlap).
  insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                             rent_amount, security_deposit, lease_status, signed_document_path)
  values ('e4000000-0000-4000-8006-0000000000c2', v_owner, v_ua2, v_ta, current_date + 800, current_date + 1165,
          1000, 1000, 'draft', 'lease/e4000000-0000-4000-8006-0000000000c2/signed-lease.pdf');
  insert into public.maintenance_request_photos (id, maintenance_request_id, storage_path, file_name, mime_type, uploaded_by)
  values
    -- On A's request, naming a path queued with B as its owner.
    ('e4000000-0000-4000-8009-0000000000d1', v_mra, 'owner/photo-b.jpg', 'b.jpg', 'image/jpeg', v_owner),
    -- On B's request, B's own.
    ('e4000000-0000-4000-8009-0000000000d2', v_mrb, 'owner/photo-own.jpg', 'own.jpg', 'image/jpeg', v_owner_b),
    -- On A's request, naming a path queued with no owner.
    ('e4000000-0000-4000-8009-0000000000d3', v_mra, 'owner/photo-unknown.jpg', 'u.jpg', 'image/jpeg', v_owner);

  delete from public.storage_object_deletions;
  insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
  values
    ('tenant-documents', 'property/' || v_pb || '/b-taken.pdf', v_owner_b::text),
    ('tenant-documents', 'property/' || v_pb || '/b-own.pdf', v_owner_b::text),
    ('tenant-documents', 'owner/unknown.pdf', null),
    ('tenant-documents', 'owner/server-named.pdf', v_owner_b::text),
    ('tenant-documents', 'lease/e4000000-0000-4000-8006-0000000000c1/signed-lease.pdf', v_owner_b::text),
    ('tenant-documents', 'lease/e4000000-0000-4000-8006-0000000000c2/signed-lease.pdf', v_owner::text),
    ('maintenance-photos', 'owner/photo-b.jpg', v_owner_b::text),
    ('maintenance-photos', 'owner/photo-own.jpg', v_owner_b::text),
    ('maintenance-photos', 'owner/photo-unknown.jpg', null);
end
$$;

set local role service_role;

do $$
begin
  insert into replay_storage_cap
  select 'owner', c.object_path from public.claim_storage_object_deletions(10) c;
end
$$;

reset role;

do $$
declare
  v_pb constant uuid := 'e4000000-0000-4000-8001-00000000b001';
begin
  insert into replay_expenses values ('storage-claim-owner', jsonb_build_object(
    'claimed', (select count(*) from replay_storage_cap where round = 'owner'),
    'foreign_document_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pb || '/b-taken.pdf'),
    'foreign_document_claimed', exists (select 1 from replay_storage_cap r
      where r.round = 'owner' and r.object_path = 'property/' || v_pb || '/b-taken.pdf'),
    'own_document_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'property/' || v_pb || '/b-own.pdf'),
    'unknown_owner_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'owner/unknown.pdf'),
    'server_document_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'owner/server-named.pdf'),
    'foreign_lease_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'lease/e4000000-0000-4000-8006-0000000000c1/signed-lease.pdf'),
    'own_lease_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'lease/e4000000-0000-4000-8006-0000000000c2/signed-lease.pdf'),
    'foreign_photo_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'owner/photo-b.jpg'),
    'own_photo_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'owner/photo-own.jpg'),
    'unknown_photo_queued', exists (select 1 from public.storage_object_deletions q
      where q.object_path = 'owner/photo-unknown.jpg')));
end
$$;

-- -----------------------------------------------------------------------------
-- M11, the catalog: the queue's access, the four triggers and the job
-- -----------------------------------------------------------------------------
insert into replay_expenses values ('storage-queue-access', jsonb_build_object(
  'rls', (select c.relrowsecurity from pg_class c where c.oid = 'public.storage_object_deletions'::regclass),
  'policies', (
    select string_agg(p.policyname || ' ' || p.cmd || ' ' || p.roles::text, ', ' order by p.policyname)
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'storage_object_deletions'),
  'client_table_privileges', (
    select count(*) from unnest(array['anon', 'authenticated']) r(role),
      unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p(priv)
    where has_table_privilege(r.role, 'public.storage_object_deletions', p.priv)),
  'client_sequence_privileges', (
    select count(*) from unnest(array['anon', 'authenticated']) r(role),
      unnest(array['usage', 'select', 'update']) p(priv)
    where has_sequence_privilege(r.role, 'public.storage_object_deletions_id_seq', p.priv))));

insert into replay_expenses values ('storage-queue-triggers', jsonb_build_object(
  'statement_level_with_old_table', (
    select string_agg(t.tgname || ' ' || c.relname || ' ' || p.proname, ', ' order by t.tgname)
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_proc p on p.oid = t.tgfoid
    where t.tgname in ('trg_documents_enqueue_deleted_files',
                       'trg_maintenance_request_photos_enqueue_deleted_files',
                       'trg_maintenance_requests_delete_documents',
                       'trg_expenses_delete_documents',
                       'trg_property_images_enqueue_deleted_files')
      and (t.tgtype & 1) = 0          -- FOR EACH STATEMENT
      and (t.tgtype & 2) = 0          -- AFTER
      and (t.tgtype & 8) = 8          -- DELETE
      and t.tgoldtable is not null
      and t.tgenabled = 'O')));

insert into replay_expenses values ('storage-cleanup-job', coalesce((
  select jsonb_build_object('schedule', j.schedule, 'command', j.command, 'active', j.active)
  from cron.job j where j.jobname = 'storage-cleanup'),
  jsonb_build_object('schedule', null, 'command', null, 'active', null)));

-- -----------------------------------------------------------------------------
-- The catalog (as postgres): EXECUTE on every new function
-- -----------------------------------------------------------------------------
insert into replay_expenses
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
  ('create_expense_recurrence', 'public.create_expense_recurrence(uuid,uuid,text,text,numeric,text,text,date,date,date)'),
  ('generate_recurring_expenses', 'public.generate_recurring_expenses()'),
  ('expenses_derive_and_check', 'public.expenses_derive_and_check()'),
  ('propagate_maintenance_unit_to_expenses', 'public.propagate_maintenance_unit_to_expenses()'),
  ('expense_recurrences_check', 'public.expense_recurrences_check()'),
  ('expenses_check_recurrence_owner', 'public.expenses_check_recurrence_owner()'),
  ('expense_occurrence_date', 'public.expense_occurrence_date(date,integer,integer)'),
  ('propagate_unit_property_to_expenses', 'public.propagate_unit_property_to_expenses()'),
  ('stop_expense_recurrences_on_property_delete', 'public.stop_expense_recurrences_on_property_delete()'),
  ('stop_expense_recurrences_on_unit_delete', 'public.stop_expense_recurrences_on_unit_delete()'),
  ('expenses_check_recurrence_writer', 'public.expenses_check_recurrence_writer()'),
  ('expense_recurrence_running', 'public.expense_recurrence_running(boolean,date,date)'),
  ('expense_recurrence_latest_entry_date', 'public.expense_recurrence_latest_entry_date(uuid,date,text,date)'),
  ('get_expense_recurrence_bounds', 'public.get_expense_recurrence_bounds(uuid)'),
  ('enqueue_deleted_document_files', 'public.enqueue_deleted_document_files()'),
  ('enqueue_deleted_maintenance_photo_files', 'public.enqueue_deleted_maintenance_photo_files()'),
  ('delete_documents_of_deleted_parents', 'public.delete_documents_of_deleted_parents()'),
  ('claim_storage_object_deletions', 'public.claim_storage_object_deletions(integer)'),
  ('settle_storage_object_deletions', 'public.settle_storage_object_deletions(bigint[],bigint[],text)'),
  ('invoke_storage_cleanup', 'public.invoke_storage_cleanup()')
) as s(name, sig);

-- -----------------------------------------------------------------------------
-- The readers (EXP-06): each counts a property expense once, maintenance
-- analytics counts it not at all, and a lease gets only its unit's costs
-- (D-24). Before/after differences: see THE READERS CASE SUBTRACTS above.
-- -----------------------------------------------------------------------------
do $$
declare
  v_owner uuid := current_setting('replay.owner_a')::uuid;
begin
  begin
    update public.properties set status = 'active' where id = 'e4000000-0000-4000-8001-00000000a002';
    -- An active lease on UA1 whose dates cover the readers' day.
    insert into public.leases (id, owner_user_id, unit_id, primary_tenant_id, start_date, end_date,
                               rent_amount, security_deposit, lease_status)
    values ('e4000000-0000-4000-8006-00000000a001', v_owner, 'e4000000-0000-4000-8002-00000000a001',
            'e4000000-0000-4000-8003-00000000a001', current_date - 60, current_date + 300, 1000, 1000, 'active');
  exception when others then
    insert into replay_expenses values ('readers-once', jsonb_build_object(
      'state', SQLSTATE, 'summary_total', null, 'summary_insurance', null, 'summary_utilities', null,
      'overview_total', null, 'monthly', null, 'property_pa1', null, 'maintenance_total', null,
      'maintenance_delta', null, 'lease_expenses', null, 'lease_rows', null));
  end;
end
$$;

select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
-- calculate_monthly_metrics is closed to owners (no page calls it), so both blocks
-- read it as postgres, with the owner's claims, and everything else as the owner.
set local role authenticated;

do $$
declare
  v_owner  uuid := current_setting('replay.owner_a')::uuid;
  v_pa1    constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_pa2    constant uuid := 'e4000000-0000-4000-8001-00000000a002';
  v_ua1    constant uuid := 'e4000000-0000-4000-8002-00000000a001';
  v_ua2    constant uuid := 'e4000000-0000-4000-8002-00000000a002';
  v_lease  constant text := 'e4000000-0000-4000-8006-00000000a001';
  v_day    date := current_date - 10;
  v_range  text := to_char(current_date - 10, 'YYYY-MM-DD') || '..' || to_char(current_date - 10, 'YYYY-MM-DD');
  v_month  text := to_char(current_date - 10, 'YYYY-MM');
  v_s0 jsonb; v_s1 jsonb;
  v_o0 jsonb; v_o1 jsonb;
  v_m0 jsonb; v_m1 jsonb;
  v_a0 jsonb; v_a1 jsonb;
  v_p0 numeric; v_p1 numeric;
begin
  if exists (select 1 from replay_expenses where label = 'readers-once') then
    return;
  end if;
  begin
    v_s0 := public.get_expense_summary(v_owner, v_day, v_day, current_date);
    v_o0 := public.get_financial_overview(v_owner, v_day, v_day, current_date);
    perform set_config('role', 'postgres', true);
    v_m0 := public.calculate_monthly_metrics(v_owner, current_date);
    perform set_config('role', 'authenticated', true);
    v_a0 := public.get_maintenance_analytics(v_owner, current_date);
    select coalesce(sum(pp.total_expenses), 0) into v_p0
    from public.get_property_performance_analytics(v_owner, v_pa1, v_range, null, current_date) pp;

    -- A whole-property cost, a cost of the leased unit, and a cost of a unit
    -- on the other property, all on the readers' day.
    insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
    values
      (v_owner, v_pa1, null,  'insurance', 1200, v_day, 'Readers Insurance Co'),
      (v_owner, v_pa1, v_ua1, 'utilities',   75, v_day, 'Readers Power Co'),
      (v_owner, v_pa2, v_ua2, 'supplies',    30, v_day, 'Readers Supply Co');

    v_s1 := public.get_expense_summary(v_owner, v_day, v_day, current_date);
    v_o1 := public.get_financial_overview(v_owner, v_day, v_day, current_date);
    perform set_config('role', 'postgres', true);
    v_m1 := public.calculate_monthly_metrics(v_owner, current_date);
    perform set_config('role', 'authenticated', true);
    v_a1 := public.get_maintenance_analytics(v_owner, current_date);
    select coalesce(sum(pp.total_expenses), 0) into v_p1
    from public.get_property_performance_analytics(v_owner, v_pa1, v_range, null, current_date) pp;

    insert into replay_expenses values ('readers-once', jsonb_build_object(
      'state', '00000',
      'summary_total', (v_s1->>'total_amount')::numeric - (v_s0->>'total_amount')::numeric,
      'summary_insurance',
        (select coalesce(sum((c->>'amount')::numeric), 0) from jsonb_array_elements(v_s1->'categories') c
          where c->>'category' = 'insurance')
        - (select coalesce(sum((c->>'amount')::numeric), 0) from jsonb_array_elements(v_s0->'categories') c
          where c->>'category' = 'insurance'),
      'summary_utilities',
        (select coalesce(sum((c->>'amount')::numeric), 0) from jsonb_array_elements(v_s1->'categories') c
          where c->>'category' = 'utilities')
        - (select coalesce(sum((c->>'amount')::numeric), 0) from jsonb_array_elements(v_s0->'categories') c
          where c->>'category' = 'utilities'),
      'overview_total',
        (v_o1->'overview'->>'total_expenses')::numeric - (v_o0->'overview'->>'total_expenses')::numeric,
      'monthly',
        (select coalesce(sum((m->>'expenses')::numeric), 0) from jsonb_array_elements(v_m1) m
          where m->>'month' = v_month)
        - (select coalesce(sum((m->>'expenses')::numeric), 0) from jsonb_array_elements(v_m0) m
          where m->>'month' = v_month),
      'property_pa1', v_p1 - v_p0,
      -- Only the old-client row (50) is an active request-linked expense now.
      'maintenance_total', (v_a1->>'total_cost')::numeric,
      'maintenance_delta', (v_a1->>'total_cost')::numeric - (v_a0->>'total_cost')::numeric,
      'lease_expenses',
        (select sum((l->>'expenses')::numeric)
         from jsonb_array_elements(v_o1->'lease_profitability'->'leases') l
         where l->>'lease_id' = v_lease),
      'lease_rows',
        (select count(*)
         from jsonb_array_elements(v_o1->'lease_profitability'->'leases') l
         where l->>'lease_id' = v_lease)));
  exception when others then
    insert into replay_expenses values ('readers-once', jsonb_build_object(
      'state', SQLSTATE, 'summary_total', null, 'summary_insurance', null, 'summary_utilities', null,
      'overview_total', null, 'monthly', null, 'property_pa1', null, 'maintenance_total', null,
      'maintenance_delta', null, 'lease_expenses', null, 'lease_rows', null));
  end;
end
$$;

reset role;

-- -----------------------------------------------------------------------------
-- M17, the monthly series through today (as A). An expense dated today counts
-- in this month's figures; one dated tomorrow counts nowhere yet, whichever
-- month tomorrow is in. On a month's last day tomorrow is next month, which
-- no series reaches anyway: the case then proves the today row only.
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true) as ignored \gset
set local role authenticated;

do $$
declare
  v_owner uuid := current_setting('replay.owner_a')::uuid;
  v_pa1   constant uuid := 'e4000000-0000-4000-8001-00000000a001';
  v_s0 jsonb; v_s1 jsonb;
  v_m0 jsonb; v_m1 jsonb;
begin
  begin
    v_s0 := public.get_expense_summary(v_owner, null, null, current_date);
    perform set_config('role', 'postgres', true);
    v_m0 := public.calculate_monthly_metrics(v_owner, current_date);
    perform set_config('role', 'authenticated', true);

    insert into public.expenses (owner_user_id, property_id, unit_id, category, amount, expense_date, vendor_name)
    values
      (v_owner, v_pa1, null, 'supplies',  40, current_date,     'Series Today Co'),
      (v_owner, v_pa1, null, 'supplies', 900, current_date + 1, 'Series Tomorrow Co');

    v_s1 := public.get_expense_summary(v_owner, null, null, current_date);
    perform set_config('role', 'postgres', true);
    v_m1 := public.calculate_monthly_metrics(v_owner, current_date);
    perform set_config('role', 'authenticated', true);

    insert into replay_expenses values ('readers-future', jsonb_build_object(
      'state', '00000',
      'summary_total',
        (v_s1->>'total_amount')::numeric - (v_s0->>'total_amount')::numeric,
      'summary_series',
        (select coalesce(sum((m->>'amount')::numeric), 0) from jsonb_array_elements(v_s1->'monthly_totals') m)
        - (select coalesce(sum((m->>'amount')::numeric), 0) from jsonb_array_elements(v_s0->'monthly_totals') m),
      'metrics_series',
        (select coalesce(sum((m->>'expenses')::numeric), 0) from jsonb_array_elements(v_m1) m)
        - (select coalesce(sum((m->>'expenses')::numeric), 0) from jsonb_array_elements(v_m0) m)));
  exception when others then
    insert into replay_expenses values ('readers-future', jsonb_build_object(
      'state', SQLSTATE, 'summary_total', null, 'summary_series', null, 'metrics_series', null));
  end;
end
$$;

reset role;

select jsonb_object_agg(label, payload)::text from replay_expenses;

rollback;
