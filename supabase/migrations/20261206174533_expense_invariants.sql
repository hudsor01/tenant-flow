-- Expense invariants (phase 66.4, PR #1156 review cycle 4). Migration M7,
-- after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers, M5 _expense_rule_safety and
-- M6 _expense_lifecycle_safety. It changes none of those files; the functions
-- it replaces start from their latest applied bodies (expense_recurrences_check
-- from M6, expenses_check_recurrence_owner from M2, which M3 to M6 left alone).
--
-- The review found a class of defect: an expense or recurring-expense rule
-- that the app keeps (in its form schema, in the payload it builds, or by
-- locking a control) and the database does not, so a stale tab, another
-- caller or a direct PostgREST write breaks it. Every such rule in the
-- phase's client code was listed; the ones that keep stored data correct and
-- had no database check are fixed here (I to L). Limits that only shape input
-- (payee and description length, trimming) stay in the app.
--
-- I. A rule's last date could fall before an entry it had already added.
--    end_date is a column the client may UPDATE (C-8), and only the edit
--    form refused a last date before the rule's latest entry, so a stale tab
--    or an API write left that entry counted after the rule's own last date.
--    expense_recurrences_check now refuses, on an UPDATE that sets end_date
--    to a new non-null value, any date before the latest entry the rule has
--    added: the occurrence before next_due_date (every occurrence before it
--    has been added), with the generator's own index arithmetic and
--    expense_occurrence_date. When next_due_date is still the first date the
--    rule has added nothing and only expense_recurrences_dates_check
--    (end_date >= start_date) applies. 22023, as the RPC's date refusals,
--    with the edit form's own words and the date as the app prints it
--    ("Dec 1, 2026"): 'The last date must be on or after <date>, the date of
--    the last entry already added.' An UPDATE that leaves end_date alone is
--    never refused, so no other edit of a rule is blocked.
--
-- J. An entry of a recurring expense could move off its rule's location.
--    The app shows no Property or Unit control for an entry (locationLocked)
--    and the database let any UPDATE change them. Exact equality with the
--    rule's CURRENT property and unit cannot be the rule: an owner may move a
--    rule to another unit of its property (C-8) while its entries keep the
--    unit they were added for ("entries already added keep their details"),
--    and M5 moves the expenses and the rules on a moved unit by their own
--    unit_id, so a rule and its older entries can sit on different units, or
--    on different properties. Refusing those entries would block their every
--    later edit, the soft delete included. So expenses_check_recurrence_owner
--    holds an entry to the location it was added at:
--      - a new entry (an INSERT with recurrence_id, or an UPDATE that sets it)
--        must be on the rule's property and unit (23514), which the RPC and
--        the generator always are;
--      - an entry that keeps its rule may change unit_id only to NULL when
--        its unit no longer exists (the units FK's set null on a hard delete,
--        M6 F), and property_id only to the property its unchanged unit is
--        now on (M5's propagate_unit_property_to_expenses, an AFTER trigger,
--        so the unit row already names the new property). Anything else is
--        refused (23514).
--    Clearing recurrence_id stays allowed (M2); the row is then a one-off
--    expense and its location is the owner's to change.
--
-- K. An expense could be made an entry of a rule by the client.
--    recurrence_id means "the rule that added this expense" (its column
--    comment), and only create_expense_recurrence and
--    generate_recurring_expenses add entries; the app never sends it. But
--    M2 refused only another owner's rule and a change from one rule to
--    another, so an owner could insert an expense with their own rule's
--    recurrence_id, or set it on a one-off, and hold a future slot the
--    generator then skips (ON CONFLICT DO NOTHING). A new trigger,
--    trg_expenses_recurrence_writer_check, refuses that for anon and
--    authenticated (42501). It is SECURITY INVOKER on purpose: current_user is
--    the role the statement runs as, so it is authenticated for a PostgREST
--    write and postgres inside the two SECURITY DEFINER functions. It sorts
--    after trg_expenses_recurrence_owner_check, so another owner's rule is
--    still refused there first, with M2's message.
--
-- L. An entry of a recurring expense could take a maintenance request.
--    Neither creating path sets maintenance_request_id, and the app's edit
--    never sends it, but an UPDATE could set it, which re-derives the
--    location from the request (M1) and ties the entry to the request's
--    later moves (M1 C-5), against J. CHECK
--    expenses_recurrence_no_request_check: recurrence_id or
--    maintenance_request_id, never both.
--
-- Existing rows. A CHECK validates every row when it is added; I and J and K
-- are triggers and fire only on a write. J and K constrain a change (where a
-- row moves, how it is linked), not a state, so no existing row can violate
-- them. For I and L, the guard below aborts before anything changes if any
-- row already breaks them, naming the rows' count; the apply then needs the
-- owner's call on those rows. Production had 1 expense (a maintenance repair,
-- no rule) on 2026-12-03 and the deployed app (main) has no recurring
-- expenses, so both counts are expected to be 0.
--
-- Statements, in order:
--   1. Guard: rules whose last date is before an entry they added (I), and
--      expenses with both a rule and a maintenance request (L).
--   2. expenses_recurrence_no_request_check (L).
--   3. expense_recurrences_check(): M6's body plus the last-date refusal (I).
--   4. expenses_check_recurrence_owner(): M2's body plus the location rules
--      (J).
--   5. expenses_check_recurrence_writer() and
--      trg_expenses_recurrence_writer_check on expenses (K).
--
-- Grants: CREATE OR REPLACE with unchanged signatures keeps the ACLs of
-- expense_recurrences_check and expenses_check_recurrence_owner (no role);
-- neither is restated. The new trigger function is revoked from public, anon
-- and authenticated and granted to no one: Postgres checks EXECUTE on a
-- trigger function only when the trigger is created, so no role needs it,
-- and nobody can call it over RPC. It reads no table.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. Guard: stop before any row changes (I, L)
-- -----------------------------------------------------------------------------
-- I: the latest entry a rule has added is occurrence n - 1, where n is
-- next_due_date's index (whole months from the first date's month, divided
-- by the step, as the generator computes it); n = 0 means none was added.
do $$
declare
  v_rules   bigint;
  v_entries bigint;
begin
  select count(*)
    into v_rules
    from (
      select r.start_date,
             r.end_date,
             s.step,
             ((extract(year from r.next_due_date)::integer
               - extract(year from r.start_date)::integer) * 12
              + extract(month from r.next_due_date)::integer
              - extract(month from r.start_date)::integer) / s.step as n
        from public.expense_recurrences r
        cross join lateral (
          select case r.frequency
                   when 'monthly' then 1
                   when 'quarterly' then 3
                   when 'yearly' then 12
                 end as step
        ) s
       where r.end_date is not null
    ) d
   where d.n >= 1
     and d.end_date < public.expense_occurrence_date(d.start_date, d.step, d.n - 1);

  select count(*)
    into v_entries
    from public.expenses e
   where e.recurrence_id is not null
     and e.maintenance_request_id is not null;

  if v_rules > 0 then
    raise exception 'expense invariants aborted: % recurring expenses have a last date before an entry they already added', v_rules;
  end if;

  if v_entries > 0 then
    raise exception 'expense invariants aborted: % expenses are both an entry of a recurring expense and a maintenance request cost', v_entries;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. An entry of a recurring expense has no maintenance request (L)
-- -----------------------------------------------------------------------------
alter table public.expenses
  add constraint expenses_recurrence_no_request_check
    check (recurrence_id is null or maintenance_request_id is null);

-- -----------------------------------------------------------------------------
-- 3. A rule's last date is not before an entry it added (I)
-- -----------------------------------------------------------------------------
-- M6's body (as applied) plus the last-date refusal, in the UPDATE branch
-- after the ended-rule refusal and before the property-vanished return, so it
-- applies to every UPDATE that sets a new non-null end_date, a stopped rule's
-- included. The schedule is read from OLD: the entries already added are the
-- ones before the stored next_due_date. expense_occurrence_date has no client
-- grant; this SECURITY DEFINER function runs it as its owner.
create or replace function public.expense_recurrences_check()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_step       integer;
  v_n          integer;
  v_last_added date;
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

    if new.end_date is not null
       and new.end_date is distinct from old.end_date then
      v_step := case old.frequency
                  when 'monthly' then 1
                  when 'quarterly' then 3
                  when 'yearly' then 12
                end;
      v_n := ((extract(year from old.next_due_date)::integer
               - extract(year from old.start_date)::integer) * 12
              + extract(month from old.next_due_date)::integer
              - extract(month from old.start_date)::integer) / v_step;
      if v_n >= 1 then
        v_last_added := public.expense_occurrence_date(old.start_date, v_step, v_n - 1);
        if new.end_date < v_last_added then
          raise exception 'The last date must be on or after %, the date of the last entry already added.',
            to_char(v_last_added, 'Mon FMDD, YYYY')
            using errcode = '22023';
        end if;
      end if;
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
  'BEFORE INSERT OR UPDATE on expense_recurrences: refuses a restart of a stopped rule (42501), an end_date that would make an ended rule produce again (42501), a new end_date before the latest entry the rule has added (22023), a property not owned by the rule owner (42501), a unit not on the property (23514) and an active rule on a soft-deleted unit (23514). Trigger-only; no role may execute it.';

-- -----------------------------------------------------------------------------
-- 4. An entry stays where it was added (J)
-- -----------------------------------------------------------------------------
-- M2's body (as applied) plus the location rules after the owner check, so a
-- link to another owner's rule is still refused there first. v_found keeps
-- the rule lookup's FOUND past the owner check. A recurrence_id with no rule
-- is still left to the FK (23503). The units lookups need SECURITY DEFINER
-- for the same reason as M2's rule lookup.
create or replace function public.expenses_check_recurrence_owner()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_rule_owner    uuid;
  v_rule_property uuid;
  v_rule_unit     uuid;
  v_found         boolean;
  v_linking       boolean;
begin
  if new.recurrence_id is null then
    return new;
  end if;

  -- OLD is read only on UPDATE.
  if tg_op = 'UPDATE' then
    if old.recurrence_id is not null and new.recurrence_id <> old.recurrence_id then
      raise exception 'An entry cannot move to another recurring expense'
        using errcode = '42501',
          detail = 'recurrence_id may be cleared, not changed to another rule.';
    end if;
  end if;

  select r.owner_user_id, r.property_id, r.unit_id
    into v_rule_owner, v_rule_property, v_rule_unit
    from public.expense_recurrences r
   where r.id = new.recurrence_id;
  v_found := found;

  if v_found and v_rule_owner is distinct from new.owner_user_id then
    raise exception 'Access denied'
      using errcode = '42501',
        detail = 'recurrence_id must reference a recurring expense of the expense owner (owner_user_id).';
  end if;

  -- A new entry: an INSERT, or an UPDATE that sets recurrence_id.
  if tg_op = 'INSERT' then
    v_linking := true;
  else
    v_linking := old.recurrence_id is null;
  end if;

  if v_linking then
    if v_found
       and (new.property_id is distinct from v_rule_property
            or new.unit_id is distinct from v_rule_unit) then
      raise exception 'An entry of a recurring expense stays on its property and unit'
        using errcode = '23514',
          detail = 'A new entry must be on its recurring expense''s property and unit (recurrence_id).';
    end if;
    return new;
  end if;

  -- An entry that keeps its rule: its unit only clears when the unit is gone.
  if new.unit_id is distinct from old.unit_id
     and not (new.unit_id is null
              and not exists (select 1 from public.units u where u.id = old.unit_id)) then
    raise exception 'An entry of a recurring expense stays on its property and unit'
      using errcode = '23514',
        detail = 'unit_id of an expense with recurrence_id changes only to null when its unit is deleted; clear recurrence_id to move it.';
  end if;

  -- Its property only follows its unchanged unit to the unit's property.
  if new.property_id is distinct from old.property_id
     and not exists (
       select 1
         from public.units u
        where u.id = new.unit_id
          and u.id = old.unit_id
          and u.property_id = new.property_id
     ) then
    raise exception 'An entry of a recurring expense stays on its property and unit'
      using errcode = '23514',
        detail = 'property_id of an expense with recurrence_id changes only when its unit moves to another property; clear recurrence_id to move it.';
  end if;

  return new;
end;
$function$;

comment on function public.expenses_check_recurrence_owner() is
  'BEFORE INSERT OR UPDATE on expenses (after trg_expenses_derive_and_check, by name): a non-null recurrence_id must reference a rule of the expense owner, and may not change to another rule (42501); a new entry must be on its rule''s property and unit, and an entry that keeps its rule changes unit only to null when its unit is deleted and property only when its unit moves (23514). Trigger-only; no role may execute it.';

-- -----------------------------------------------------------------------------
-- 5. Only the recurring expense adds its entries (K)
-- -----------------------------------------------------------------------------
-- SECURITY INVOKER (the default), so current_user is the role the INSERT or
-- UPDATE runs as: authenticated or anon for a PostgREST write, postgres inside
-- create_expense_recurrence and generate_recurring_expenses (both SECURITY
-- DEFINER), and service_role or postgres for a privileged write. It reads no
-- table, so search_path is empty. BEFORE INSERT OR UPDATE OF recurrence_id
-- with a WHEN clause: only a write that names a non-null recurrence_id runs
-- it, and the body refuses only a new link (an INSERT, or an UPDATE from
-- NULL); keeping or clearing a link passes. The name sorts after
-- trg_expenses_recurrence_owner_check, so a link to another owner's rule is
-- refused there first (M2's 'Access denied').
create function public.expenses_check_recurrence_writer()
  returns trigger
  language plpgsql
  set search_path = ''
as $function$
declare
  v_linking boolean;
begin
  -- OLD is read only on UPDATE.
  if tg_op = 'INSERT' then
    v_linking := true;
  else
    v_linking := old.recurrence_id is null;
  end if;

  if v_linking and current_user in ('anon', 'authenticated') then
    raise exception 'Only a recurring expense adds its own entries'
      using errcode = '42501',
        detail = 'recurrence_id is set by create_expense_recurrence and generate_recurring_expenses only; it may be cleared, not set.';
  end if;

  return new;
end;
$function$;

revoke all on function public.expenses_check_recurrence_writer() from public, anon, authenticated;

comment on function public.expenses_check_recurrence_writer() is
  'BEFORE INSERT OR UPDATE OF recurrence_id on expenses, when recurrence_id is set: refuses anon and authenticated a new link of an expense to a recurring expense (42501); only create_expense_recurrence and generate_recurring_expenses add entries. SECURITY INVOKER so current_user is the writing role. Trigger-only; no role may execute it.';

create trigger trg_expenses_recurrence_writer_check
  before insert or update of recurrence_id on public.expenses
  for each row
  when (new.recurrence_id is not null)
  execute function public.expenses_check_recurrence_writer();
