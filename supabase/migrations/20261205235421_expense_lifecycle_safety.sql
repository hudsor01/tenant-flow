-- Expense lifecycle safety (phase 66.4, PR #1156 review cycle 2). Migration
-- M6, after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers and M5 _expense_rule_safety. It
-- changes none of those files; the functions it replaces start from their
-- latest applied bodies (M5's).
--
-- Two review cycles found the same class of defect: a parent of an expense or
-- of a recurring rule changes lifecycle state and the expense or rule side is
-- left inconsistent. Every lifecycle transition of every table an expense or
-- a rule references (users, properties, units, maintenance_requests,
-- expense_recurrences) or derives from (leases, through the readers only;
-- documents and document_categories, for receipts) was enumerated; the gaps
-- left after M5 are all about units, plus one on document categories:
--
-- E. A rule on a soft-deleted unit generated entries forever.
--    The app deletes a unit by setting units.status = 'inactive'
--    (unitMutations.delete), and every unit list hides it. The generator
--    filtered only the property's status, so a rule on that unit kept adding
--    an entry every month against a unit the owner can no longer see, and a
--    reactivated unit would have kept them all. As M5 D does for a property:
--    soft deleting a unit stops its rules (trg_unit_delete_stops_expense_
--    recurrences), rules already on a soft-deleted unit are stopped here, and
--    the generator skips a rule whose unit is soft-deleted as a second line.
--    A stopped rule cannot be restarted (M2), so a reactivated unit starts no
--    back-fill; the owner adds a new rule if the costs resume. Expenses on the
--    unit are kept: they are costs that happened, and every reader still
--    counts them on their property.
--
-- F. A hard-deleted unit widened its rules to the whole property.
--    expense_recurrences.unit_id is ON DELETE SET NULL, so a hard delete
--    (units_delete_owner lets an owner make one through PostgREST; a property
--    hard delete cascades to its units) turned a rule for one unit into a
--    live whole-property rule that the owner never created. The unit's rules
--    now stop first (trg_unit_hard_delete_stops_expense_recurrences, BEFORE
--    DELETE, so it runs before the FK's set null); the set null still clears
--    unit_id. On a property hard delete the property's own cascade deletes
--    the rules, so they are left alone there. A whole-property expense recorded against the unit keeps its
--    row with no unit, as M1 decided: it is a cost that happened.
--
-- G. An active rule could be pointed at a soft-deleted unit.
--    create_expense_recurrence checks the property's status but not the
--    unit's, and authenticated may UPDATE expense_recurrences.unit_id (C-8).
--    The app's unit pickers hide soft-deleted units (unitQueries.byProperty,
--    .neq("status", "inactive")), but an API caller could create a rule on a
--    soft-deleted unit (with its catch-up entries) or move a live rule onto
--    one. expense_recurrences_check now refuses an ACTIVE rule that names a
--    soft-deleted unit, for every role (23514, "The unit has been deleted"):
--    after E that is an invariant, so the refusal can never block a write
--    that E's stop or M5's moves make (both leave the rule stopped).
--
-- H. A default document category could be deleted through the API.
--    Phase 66 (20260428000019_v26_phase_66_category_mutations_rpcs) made the
--    seven seeded categories undeletable: the settings UI shows no delete for
--    them and reassign_document_category refuses one (42501). The table's
--    DELETE policy, though, held only the owner, so a direct DELETE removed
--    one, and removing 'receipt' made validate_document_category refuse every
--    receipt upload (the client re-creates it before each upload as a patch).
--    Two other writes reach the same state: the UPDATE policy let the owner
--    set is_default = false (then delete it) or rename the slug. Now the
--    DELETE policy also requires is_default = false; authenticated may UPDATE
--    only label (the one column the app edits; sort_order changes go through
--    the SECURITY DEFINER reorder_document_categories RPC, which needs no
--    grant); and every owner's missing defaults are restored by
--    seed_default_document_categories (ON CONFLICT DO NOTHING, so an existing
--    row and its label are untouched). A custom category stays deletable.
--
-- Statements, in order:
--   1. stop_expense_recurrences_on_unit_delete() and its two triggers on
--      units: the soft delete (E) and the hard delete (F).
--   2. Stop the active rules already on a soft-deleted unit (E).
--   3. expense_recurrences_check(): M5's body plus the soft-deleted-unit
--      refusal (G).
--   4. generate_recurring_expenses(): M5's body plus the soft-deleted-unit
--      skip in its rule query (E).
--   5. document_categories: the DELETE policy keeps defaults, authenticated
--      may UPDATE only label, and missing defaults are restored (H).
--
-- Grants: CREATE OR REPLACE with unchanged signatures keeps the ACLs of
-- expense_recurrences_check (no role) and generate_recurring_expenses
-- (service_role); neither is restated. The new trigger function is SECURITY
-- DEFINER with search_path pinned, revoked from public, anon and
-- authenticated, and granted to no one: Postgres checks EXECUTE on a trigger
-- function only when the trigger is created, so no role needs it, and nobody
-- can call it over RPC.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. Deleting a unit stops its rules (E, F)
-- -----------------------------------------------------------------------------
-- One function, two triggers. The soft delete is AFTER UPDATE OF status, on
-- the transition to the sentinel only, as M5's property trigger. The hard
-- delete is BEFORE DELETE: Postgres fires the FK's ON DELETE SET NULL after
-- the row is gone, so only a BEFORE trigger still finds the rules by unit_id.
-- A rule whose property no longer exists is left alone: that is a property
-- hard delete cascading to the unit, and the property's own cascade deletes
-- the rule. Updating it there would fail the delete: Postgres re-checks a
-- foreign key on any update of a row written earlier in the same transaction
-- (the replay's property-hard-delete case, whose rule the generator advanced
-- just before), and the property it names is gone (23503). RETURN OLD: the
-- BEFORE DELETE trigger must return a row for the delete to go ahead, and an
-- AFTER trigger's return value is ignored. SECURITY DEFINER so the owner's
-- unit write can stop the rules whatever RLS allows.
create function public.stop_expense_recurrences_on_unit_delete()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  update public.expense_recurrences r
     set active = false
   where r.unit_id = old.id
     and r.active
     and exists (select 1 from public.properties p where p.id = r.property_id);

  return old;
end;
$function$;

revoke all on function public.stop_expense_recurrences_on_unit_delete() from public, anon, authenticated;

comment on function public.stop_expense_recurrences_on_unit_delete() is
  'AFTER UPDATE on units when status becomes inactive (soft delete), and BEFORE DELETE on units: stops the unit''s recurring expense rules, so a reactivated unit back-fills nothing and a hard-deleted unit''s rules do not become whole-property rules. Trigger-only; no role may execute it.';

create trigger trg_unit_delete_stops_expense_recurrences
  after update of status on public.units
  for each row
  when (new.status = 'inactive' and old.status is distinct from 'inactive')
  execute function public.stop_expense_recurrences_on_unit_delete();

create trigger trg_unit_hard_delete_stops_expense_recurrences
  before delete on public.units
  for each row
  execute function public.stop_expense_recurrences_on_unit_delete();

-- -----------------------------------------------------------------------------
-- 2. Stop the rules already on a soft-deleted unit (E)
-- -----------------------------------------------------------------------------
update public.expense_recurrences r
   set active = false
  from public.units u
 where u.id = r.unit_id
   and u.status = 'inactive'
   and r.active;

-- -----------------------------------------------------------------------------
-- 3. An active rule cannot name a soft-deleted unit (G)
-- -----------------------------------------------------------------------------
-- M5's body (as applied) plus the last refusal. It runs after the
-- unit-on-property check, so a unit of another property is still reported as
-- that. It refuses only an ACTIVE rule: stopping a rule, and the stops of
-- statement 1 and of M5, always pass, and after statement 2 no active rule
-- names a soft-deleted unit, so no edit of an existing rule meets it unless
-- it points the rule at one.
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

  if new.active and exists (
    select 1
      from public.units u
     where u.id = new.unit_id
       and u.status = 'inactive'
  ) then
    raise exception 'The unit has been deleted'
      using errcode = '23514',
        detail = 'An active recurring expense cannot name a soft-deleted unit (status inactive).';
  end if;

  return new;
end;
$function$;

comment on function public.expense_recurrences_check() is
  'BEFORE INSERT OR UPDATE on expense_recurrences: refuses a restart of a stopped rule (42501), an end_date that would make an ended rule produce again (42501), a property not owned by the rule owner (42501), a unit not on the property (23514) and an active rule on a soft-deleted unit (23514). Trigger-only; no role may execute it.';

-- -----------------------------------------------------------------------------
-- 4. The generator skips a rule on a soft-deleted unit (E)
-- -----------------------------------------------------------------------------
-- M5's body (as applied) with one more predicate in the rule query, after the
-- soft-deleted-property one: a second line behind statement 1, as that one is
-- behind M5's property trigger. A rule with no unit passes it.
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
       and not exists (
             select 1
               from public.units u
              where u.id = r.unit_id
                and u.status = 'inactive')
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
  'pg_cron job (05:15 UTC daily, after generate-rent-charges at 05:00): inserts each due occurrence of every active recurring expense rule as an expenses row, from next_due_date (never start_date) up to the UTC day (66.3.1 DATE-03) and the rule''s end_date, then advances next_due_date. Skips stopped rules, rules past end_date, rules on soft-deleted properties and rules on soft-deleted units; does not skip lapsed owners (C-2). Each rule runs in its own subtransaction: a rule whose insert or update raises is skipped (nothing of it kept, retried next run), logged with RAISE WARNING, and the run writes one user_errors row (error_code RECURRING_EXPENSE_FAILURE) listing up to 100 skipped rules, and the other rules still generate. Idempotent via the (recurrence_id, expense_date) unique index + on conflict do nothing, so a deleted entry is never re-created. Batches of 10000 with FOR UPDATE SKIP LOCKED. service_role-only. Returns the count inserted.';

-- -----------------------------------------------------------------------------
-- 5. Default document categories cannot be deleted (H)
-- -----------------------------------------------------------------------------
-- The DELETE policy is production's (prod-baseline/policies.sql, read
-- 2026-12-03) plus the is_default term; still one policy per operation, to
-- authenticated only. reassign_document_category (SECURITY DEFINER) deletes
-- a custom category past RLS, and a user's cascade is an FK action that RLS
-- does not see, so neither changes.
drop policy if exists "owners delete own categories" on public.document_categories;
create policy "owners delete own categories" on public.document_categories
  as permissive for delete to authenticated
  using ((owner_user_id = (select auth.uid())) and (is_default = false));
comment on policy "owners delete own categories" on public.document_categories is
  'An owner deletes only their own custom categories; the seeded defaults (is_default) cannot be deleted.';

-- Without this the policy above is two calls from useless: set is_default =
-- false (or rename the slug) through the UPDATE policy, then delete. The app
-- updates label only (documentCategoryMutations.update); the slug is
-- canonical, is_default is the seed's, and sort_order goes through
-- reorder_document_categories. Precedent: the users, leases and
-- expense_recurrences column grants.
revoke update on public.document_categories from authenticated;
grant update (label) on public.document_categories to authenticated;

-- Every owner gets back any default that was deleted while the policy allowed
-- it. The seed inserts the seven with ON CONFLICT (owner_user_id, slug) DO
-- NOTHING, so an existing row and an owner's renamed label are untouched.
do $$
declare
  v_user uuid;
begin
  for v_user in select u.id from public.users u loop
    perform public.seed_default_document_categories(v_user);
  end loop;
end $$;
