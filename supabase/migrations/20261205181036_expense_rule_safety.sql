-- Expense rule safety (phase 66.4, PR #1156 review cycle 1). Migration M5,
-- after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts and M4 _expense_readers. It changes none of those
-- files; the functions it replaces start from their applied bodies.
--
-- Four defects the review found, and the fix for each:
--
-- A. One failing rule stopped the daily run for everyone.
--    generate_recurring_expenses inserted every owner's due entries in one
--    statement block, so a single rule whose entry insert raised (23514 "The
--    unit is not on this property" after its unit moved, a 42501, anything)
--    rolled back the whole run, every day, for every owner. Each rule now runs
--    in its own BEGIN ... EXCEPTION block (a subtransaction): a failing rule is
--    skipped with nothing of it kept (no entries, next_due_date unchanged, so
--    it is retried the next day), the other rules keep theirs, and the failure
--    is recorded twice: RAISE WARNING per rule (the Postgres log, as
--    process_account_deletions does for one failed account) and one
--    user_errors row per run, error_code RECURRING_EXPENSE_FAILURE, listing
--    up to 100 skipped rules (the table check_cron_health already writes
--    CRON_FAILURE rows to; a skipped rule does not fail the job, so
--    check_cron_health never sees it).
--    The return value still counts only the entries actually inserted, and the
--    rule query (LIMIT 10000 ... FOR UPDATE OF r SKIP LOCKED) is unchanged.
--
-- B. Moving a unit to another property left its costs behind.
--    The unit edit form lets an owner pick another of their properties
--    (unit-form-fields.tsx property_id select; units_update_owner only holds
--    the new property to the caller, and no trigger on units refuses the
--    move). Expenses and rules store property_id since M1/M2, so after a move
--    a request-linked expense still named the old property and
--    expenses_derive_and_check refused any later edit or soft delete of it
--    (42501, path b), a unit-linked expense or rule named a unit that is not
--    on its property, so expense_recurrences_check refused every rule update,
--    Stop included (23514), and the generator's insert for that rule raised
--    (23514, which defect A turned into a stopped run). Consistent with C-5
--    (a moved request moves its costs), a moved unit now moves its costs:
--    trg_unit_property_to_expenses copies the unit's new property to every
--    expense on the unit (by unit_id, or by a maintenance request on the unit,
--    whose expense may have had its unit cleared) and to every rule on the
--    unit. A rule moved onto a soft-deleted property is stopped (as D below
--    stops one whose property is soft-deleted). Every moved row still passes
--    the derive and check triggers, so a unit moved onto another account's
--    property is refused (42501) when it has costs. authenticated cannot make
--    that move (units_update_owner's WITH CHECK holds both owner_user_id and
--    the new property to the caller); only a privileged write could, and the
--    refusal is right for it too. Rows that drifted between M1's apply and
--    this file are repaired first, behind a guard that aborts before any row
--    changes if one would land on another account's property.
--
-- C. An ended rule could be revived with an unbounded back-fill.
--    A rule has ended when next_due_date > end_date (the generator skips it).
--    end_date is a column the client may UPDATE (C-8), and the Recurring tab
--    offers Edit on an ended rule, so clearing end_date, or moving it to on or
--    after next_due_date, made the rule due again, and the next run inserted
--    every occurrence from the old next_due_date to today, with no 12-month
--    cap. expense_recurrences_check now refuses that UPDATE for every role
--    (42501, "An ended recurring expense cannot be extended", detail "Add a
--    new recurring expense instead.", as a restart of a stopped rule is
--    refused). Moving an ended rule's end_date earlier, stopping it, or
--    editing its other columns is still allowed.
--    Extending a rule that has NOT ended cannot back-fill: its next_due_date
--    is the first occurrence not yet created, and the daily run keeps that
--    within a day of today, so a later end_date only lets future occurrences
--    through. The one way a not-ended rule falls behind is a rule the run
--    keeps skipping under A; its missed occurrences are created once the
--    cause is fixed, and those are costs that really fell due.
--
-- D. A rule on a soft-deleted property stayed live forever.
--    The generator skips a rule whose property is soft-deleted but never
--    advances it, so the Recurring tab showed it as running, and reactivating
--    the property back-filled every skipped month. The app offers no restore,
--    but properties_update_owner lets an owner set status back to 'active'
--    through PostgREST, and a privileged write can too. Decision: soft
--    deleting a property stops its rules
--    (trg_property_delete_stops_expense_recurrences), as
--    anonymize_deleted_user stops a departing owner's rules, and rules
--    already on a soft-deleted property are stopped here. A stopped
--    rule cannot be restarted, so a reactivated property starts no back-fill;
--    the owner adds a new rule if the costs resume. Rejected: keeping the rules
--    live and capping the back-fill at reactivation. The tab would go on
--    showing rules that create nothing, and a cap needs a reactivation date
--    no table records. The generator keeps its soft-deleted-property filter
--    as a second line.
--
-- Statements, in order:
--   1. Guard, then repair the expenses and rules whose unit is now on another
--      property (B).
--   2. propagate_unit_property_to_expenses() + trg_unit_property_to_expenses
--      on units (B).
--   3. expense_recurrences_check(): M2's body plus the ended-rule refusal (C).
--   4. stop_expense_recurrences_on_property_delete() +
--      trg_property_delete_stops_expense_recurrences on properties (D).
--   5. Stop the active rules already on a soft-deleted property (D).
--   6. generate_recurring_expenses(): M2's body with each rule in its own
--      exception block (A).
--
-- Grants: CREATE OR REPLACE with unchanged signatures keeps the ACLs of
-- expense_recurrences_check (no role) and generate_recurring_expenses
-- (service_role); neither is restated. The two new trigger functions are
-- SECURITY DEFINER with search_path pinned, revoked from public, anon and
-- authenticated, and granted to no one: Postgres checks EXECUTE on a trigger
-- function only when the trigger is created, so no role needs it, and nobody
-- can call either over RPC.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. Repair rows whose unit moved before this file (B)
-- -----------------------------------------------------------------------------
-- Guard: stop before any row changes if a repaired row would land on a
-- property of another account (the derive and check triggers would refuse it
-- with 42501 part way; this says why instead).
do $$
declare
  v_bad bigint;
begin
  select
    (select count(*)
       from public.expenses e
       join public.maintenance_requests mr on mr.id = e.maintenance_request_id
       join public.units u on u.id = mr.unit_id
       join public.properties p on p.id = u.property_id
      where e.property_id <> u.property_id
        and p.owner_user_id is distinct from e.owner_user_id)
  + (select count(*)
       from public.expenses e
       join public.units u on u.id = e.unit_id
       join public.properties p on p.id = u.property_id
      where e.maintenance_request_id is null
        and e.property_id <> u.property_id
        and p.owner_user_id is distinct from e.owner_user_id)
  + (select count(*)
       from public.expense_recurrences r
       join public.units u on u.id = r.unit_id
       join public.properties p on p.id = u.property_id
      where r.property_id <> u.property_id
        and p.owner_user_id is distinct from r.owner_user_id)
    into v_bad;

  if v_bad > 0 then
    raise exception 'repair aborted: % expenses or recurring expenses sit on a unit now on another account''s property', v_bad;
  end if;
end $$;

-- A request-linked expense follows its request's unit's property (its own
-- unit_id is that unit or NULL).
update public.expenses e
   set property_id = u.property_id
  from public.maintenance_requests mr
  join public.units u on u.id = mr.unit_id
 where mr.id = e.maintenance_request_id
   and e.property_id <> u.property_id;

-- Any other expense on a unit follows the unit's property.
update public.expenses e
   set property_id = u.property_id
  from public.units u
 where u.id = e.unit_id
   and e.maintenance_request_id is null
   and e.property_id <> u.property_id;

-- A rule on a unit follows the unit's property. A rule that lands on a
-- soft-deleted property is stopped by statement 5.
update public.expense_recurrences r
   set property_id = u.property_id
  from public.units u
 where u.id = r.unit_id
   and r.property_id <> u.property_id;

-- -----------------------------------------------------------------------------
-- 2. A moved unit moves its costs (B)
-- -----------------------------------------------------------------------------
-- AFTER UPDATE OF property_id with a WHEN clause, as
-- trg_maintenance_unit_to_expenses (M1, C-5): WHEN compares the rows as
-- written, so the unit edit form, which always sends property_id, fires it
-- only on a real move. AFTER, so the unit row already names its new property
-- when the derive and check triggers of the moved rows look it up.
-- Expenses: every row on the unit (unit_id), and every row of a maintenance
-- request on the unit (its unit_id may have been cleared; path b of
-- expenses_derive_and_check holds its property to the request's unit's).
-- Soft-deleted rows move too, so none is left that a later write would fail.
-- Rules: every rule on the unit; one moved onto a soft-deleted property is
-- stopped (D).
-- SECURITY DEFINER so the owner's unit update can write the expense and rule
-- rows (authenticated has no UPDATE on expense_recurrences.property_id, C-8).
create function public.propagate_unit_property_to_expenses()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  update public.expenses e
     set property_id = new.property_id
   where e.property_id <> new.property_id
     and (e.unit_id = new.id
          or e.maintenance_request_id in (
               select mr.id
                 from public.maintenance_requests mr
                where mr.unit_id = new.id));

  update public.expense_recurrences r
     set property_id = new.property_id,
         active = r.active and exists (
           select 1
             from public.properties p
            where p.id = new.property_id
              and p.status <> 'inactive')
   where r.unit_id = new.id
     and r.property_id <> new.property_id;

  return new;
end;
$function$;

revoke all on function public.propagate_unit_property_to_expenses() from public, anon, authenticated;

comment on function public.propagate_unit_property_to_expenses() is
  'AFTER UPDATE on units when the property changes: moves every expense on the unit (by unit_id or by a maintenance request on it) and every recurring expense rule on it to the new property, and stops a rule moved onto a soft-deleted property. Trigger-only; no role may execute it.';

create trigger trg_unit_property_to_expenses
  after update of property_id on public.units
  for each row
  when (old.property_id is distinct from new.property_id)
  execute function public.propagate_unit_property_to_expenses();

-- -----------------------------------------------------------------------------
-- 3. An ended rule cannot be extended (C)
-- -----------------------------------------------------------------------------
-- M2's body (as applied) plus the second refusal in the UPDATE branch. Ended
-- means the old row's next_due_date is past its end_date. Refused when the
-- new row is active and its end_date would admit next_due_date again (NULL,
-- or on or after it). For every role, as the restart refusal is. Allowed: an
-- earlier end_date, stopping it, and any edit that leaves end_date alone.
create or replace function public.expense_recurrences_check()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  -- OLD is read only on UPDATE.
  if tg_op = 'UPDATE' then
    if old.active = false and new.active = true then
      raise exception 'A stopped recurring expense cannot be restarted'
        using errcode = '42501',
          detail = 'Add a new recurring expense instead.';
    end if;

    if new.active
       and old.end_date is not null
       and old.next_due_date > old.end_date
       and (new.end_date is null or new.end_date >= new.next_due_date) then
      raise exception 'An ended recurring expense cannot be extended'
        using errcode = '42501',
          detail = 'Add a new recurring expense instead.';
    end if;

    if new.property_id = old.property_id
       and not exists (select 1 from public.properties p where p.id = new.property_id) then
      return new;
    end if;
  end if;

  if not exists (
    select 1
      from public.properties p
     where p.id = new.property_id
       and p.owner_user_id = new.owner_user_id
  ) then
    raise exception 'Access denied'
      using errcode = '42501',
        detail = 'property_id must reference a property owned by the rule owner (owner_user_id).';
  end if;

  if new.unit_id is not null and not exists (
    select 1
      from public.units u
     where u.id = new.unit_id
       and u.property_id = new.property_id
  ) then
    raise exception 'The unit is not on this property'
      using errcode = '23514',
        detail = 'unit_id must reference a unit of the rule''s property (property_id).';
  end if;

  return new;
end;
$function$;

comment on function public.expense_recurrences_check() is
  'BEFORE INSERT OR UPDATE on expense_recurrences: refuses a restart of a stopped rule (42501), an end_date that would make an ended rule produce again (42501), a property not owned by the rule owner (42501) and a unit not on the property (23514). Trigger-only; no role may execute it.';

-- -----------------------------------------------------------------------------
-- 4. Soft deleting a property stops its rules (D)
-- -----------------------------------------------------------------------------
-- AFTER UPDATE OF status, on the transition to the soft-delete sentinel only,
-- as trg_security_property_deleted. anonymize_deleted_user's properties
-- update fires it too; its own statement then stops the owner's remaining
-- rules. SECURITY DEFINER so the owner's property update can write the rules
-- whatever RLS allows.
create function public.stop_expense_recurrences_on_property_delete()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  update public.expense_recurrences r
     set active = false
   where r.property_id = new.id
     and r.active;

  return new;
end;
$function$;

revoke all on function public.stop_expense_recurrences_on_property_delete() from public, anon, authenticated;

comment on function public.stop_expense_recurrences_on_property_delete() is
  'AFTER UPDATE on properties when status becomes inactive (soft delete): stops the property''s recurring expense rules, so a reactivated property back-fills nothing. Trigger-only; no role may execute it.';

create trigger trg_property_delete_stops_expense_recurrences
  after update of status on public.properties
  for each row
  when (new.status = 'inactive' and old.status is distinct from 'inactive')
  execute function public.stop_expense_recurrences_on_property_delete();

-- -----------------------------------------------------------------------------
-- 5. Stop the rules already on a soft-deleted property (D)
-- -----------------------------------------------------------------------------
update public.expense_recurrences r
   set active = false
  from public.properties p
 where p.id = r.property_id
   and p.status = 'inactive'
   and r.active;

-- -----------------------------------------------------------------------------
-- 6. One failing rule no longer stops the run (A)
-- -----------------------------------------------------------------------------
-- M2's body (as applied) with each rule's work inside BEGIN ... EXCEPTION.
-- The rule query is unchanged: the FOR UPDATE row locks belong to the outer
-- transaction, so a rolled-back rule keeps its lock until the run ends and an
-- overlapping run still skips it. v_rule_rows counts one rule's inserts and is
-- added to v_inserted only after the rule's next_due_date update succeeded,
-- since PL/pgSQL variables are not rolled back with the subtransaction.
-- A skipped rule is logged with RAISE WARNING at once, and the run then
-- writes ONE user_errors row naming up to 100 skipped rules (rule id, owner
-- id, SQLSTATE, message). user_id stays NULL (system-generated, as
-- check_cron_health's rows).
create or replace function public.generate_recurring_expenses()
returns integer
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_rule      public.expense_recurrences;
  v_step      integer;
  v_last      date;
  v_n         integer;
  v_date      date;
  v_rows      integer;
  v_rule_rows integer;
  v_inserted  integer := 0;
  v_failed    integer := 0;
  v_failures  jsonb := '[]'::jsonb;
begin
  for v_rule in
    select r.*
      from public.expense_recurrences r
      join public.properties p on p.id = r.property_id
     where r.active
       -- UTC day on purpose (66.3.1 DATE-03): generates through the current
       -- UTC day (cron generate-recurring-expenses, 05:15 UTC). Each
       -- expense_date comes from the rule's first date and frequency, never
       -- the run day, so no entry date is wrong. An entry appears up to one
       -- evening early for a Central owner (05:15 UTC is 23:15 CST the day
       -- before), as next month's rent charge does.
       and r.next_due_date <= current_date
       and (r.end_date is null or r.next_due_date <= r.end_date)
       and p.status <> 'inactive'
     order by r.id
     limit 10000
       for update of r skip locked
  loop
    begin
      v_step := case v_rule.frequency
                  when 'monthly' then 1
                  when 'quarterly' then 3
                  when 'yearly' then 12
                end;
      v_last := least(current_date, coalesce(v_rule.end_date, current_date));

      -- The occurrence index of next_due_date: whole months from the first
      -- date's month, divided by the step (never below the first occurrence).
      v_n := greatest(
        ((extract(year from v_rule.next_due_date)::integer
          - extract(year from v_rule.start_date)::integer) * 12
         + extract(month from v_rule.next_due_date)::integer
         - extract(month from v_rule.start_date)::integer) / v_step,
        0);

      v_rule_rows := 0;
      loop
        v_date := public.expense_occurrence_date(v_rule.start_date, v_step, v_n);
        exit when v_date > v_last;
        -- Never before next_due_date, even if it was set off the schedule.
        if v_date >= v_rule.next_due_date then
          insert into public.expenses (
            owner_user_id, property_id, unit_id, category, vendor_name, amount,
            description, expense_date, recurrence_id, status
          )
          values (
            v_rule.owner_user_id, v_rule.property_id, v_rule.unit_id, v_rule.category,
            v_rule.vendor_name, v_rule.amount, v_rule.description, v_date, v_rule.id, 'active'
          )
          on conflict (recurrence_id, expense_date) where recurrence_id is not null do nothing;
          get diagnostics v_rows = row_count;
          v_rule_rows := v_rule_rows + v_rows;
        end if;
        v_n := v_n + 1;
      end loop;

      update public.expense_recurrences
         set next_due_date = v_date
       where id = v_rule.id;

      v_inserted := v_inserted + v_rule_rows;
    exception when others then
      -- The rule's entries and its next_due_date update are rolled back; it is
      -- retried on the next run. Every other rule keeps its entries.
      raise warning 'generate_recurring_expenses: skipped rule % (SQLSTATE %): %',
        v_rule.id, sqlstate, sqlerrm;
      v_failed := v_failed + 1;
      if v_failed <= 100 then
        v_failures := v_failures || jsonb_build_array(jsonb_build_object(
          'rule_id', v_rule.id,
          'owner_user_id', v_rule.owner_user_id,
          'sqlstate', sqlstate,
          'message', sqlerrm));
      end if;
    end;
  end loop;

  -- One row per run that skipped a rule, never one per rule: a fixed message
  -- per rule would trip notify_critical_error's same-message spike alert once
  -- for every rule past the tenth. Its own block, so a failure to log cannot
  -- undo the rules that did generate.
  if v_failed > 0 then
    begin
      insert into public.user_errors (error_type, error_code, error_message, context)
      values (
        'application',
        'RECURRING_EXPENSE_FAILURE',
        format('generate_recurring_expenses skipped %s recurring expense rule(s)', v_failed),
        jsonb_build_object(
          'job', 'generate-recurring-expenses',
          'failed', v_failed,
          'inserted', v_inserted,
          'rules', v_failures
        )
      );
    exception when others then
      raise warning 'generate_recurring_expenses: could not log % skipped rule(s): %', v_failed, sqlerrm;
    end;
  end if;

  return v_inserted;
end;
$function$;

comment on function public.generate_recurring_expenses() is
  'pg_cron job (05:15 UTC daily, after generate-rent-charges at 05:00): inserts each due occurrence of every active recurring expense rule as an expenses row, from next_due_date (never start_date) up to the UTC day (66.3.1 DATE-03) and the rule''s end_date, then advances next_due_date. Skips stopped rules, rules past end_date and rules on soft-deleted properties; does not skip lapsed owners (C-2). Each rule runs in its own subtransaction: a rule whose insert or update raises is skipped (nothing of it kept, retried next run), logged with RAISE WARNING, and the run writes one user_errors row (error_code RECURRING_EXPENSE_FAILURE) listing up to 100 skipped rules, and the other rules still generate. Idempotent via the (recurrence_id, expense_date) unique index + on conflict do nothing, so a deleted entry is never re-created. Batches of 10000 with FOR UPDATE SKIP LOCKED. service_role-only. Returns the count inserted.';
