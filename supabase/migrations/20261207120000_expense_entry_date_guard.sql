-- Expense entry date guard (phase 66.4, PR #1156 review cycle 5). Migration
-- M8, after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers, M5 _expense_rule_safety,
-- M6 _expense_lifecycle_safety and M7 _expense_invariants. It changes none of
-- those files; the one function it replaces, expenses_check_recurrence_owner,
-- starts from its latest applied body (M7's).
--
-- M. An entry of a recurring expense could take a date its rule still adds.
--    A rule adds every occurrence before its next_due_date (the RPC and the
--    generator both insert up to a day, then set next_due_date to the first
--    occurrence after it), and the generator adds the ones from next_due_date
--    on with ON CONFLICT (recurrence_id, expense_date) DO NOTHING, so a
--    deleted entry is never re-created. But the owner can edit an entry's
--    expense_date, and nothing refused a date on or after next_due_date: an
--    entry moved onto the next occurrence holds that slot, the generator
--    skips it, and that period's expense is lost (one entry where there
--    should be two, with nothing logged).
--
--    expenses_check_recurrence_owner now refuses, for every role (it is a
--    trigger), an UPDATE that changes the expense_date of an entry that keeps
--    its rule to a date on or after the rule's next_due_date while the rule
--    still adds entries: active, and not ended (no end_date, or next_due_date
--    on or before it), the generator's own conditions. The rule is read in
--    the function's existing rule lookup.
--
--    What is refused, and why no more:
--      - Every date from next_due_date on, not only the occurrence dates the
--        generator will insert: one bound the edit form can show and enforce
--        (the date field's maximum), instead of a scatter of single refused
--        days, and an entry dated past its rule's next occurrence would leave
--        the rule's schedule and its entries out of step. A date after the
--        rule's end_date is refused too (it is after next_due_date): an entry
--        counted after its rule's own last date is what M7 I keeps out.
--      - Not for a stopped or ended rule. A stopped rule cannot be restarted
--        (42501, since M2) and an ended rule cannot be extended (42501, since
--        M5), so neither adds an entry again: no date of theirs is the
--        generator's, and moving their entries loses nothing.
--      - Not a date before the rule's start_date: the generator never goes
--        back before next_due_date, so the slot is no one's.
--      - Not a past occurrence date: a slot whose entry exists (a soft-deleted
--        one included) is refused by expenses_recurrence_date_key (23505,
--        RECURRENCE_DATE_TAKEN_MESSAGE in the app), and a slot whose entry was
--        hard-deleted is never revisited by the generator, so taking it loses
--        nothing.
--      - Not an INSERT, nor an UPDATE that sets recurrence_id: the RPC and the
--        generator insert at dates on or after the next_due_date they then
--        advance, so the check applies only to the date of an entry that
--        keeps its rule. A client cannot add an entry at all (M7 K), and
--        clearing recurrence_id still frees the row (it is then a one-off,
--        with no slot to hold).
--      - An UPDATE that leaves expense_date alone is never refused, so no
--        other edit of an entry is blocked, M5's unit-move propagation and
--        M6's unit set-null included.
--
--    No lock is needed. next_due_date only moves forward (clients cannot
--    write it, C-8; only the generator advances it), and a rule only goes
--    from live to stopped or ended, never back. So the value this trigger
--    reads can only be older than the one a concurrent generator run will
--    commit, which makes the bound stricter, never looser; a move onto a slot
--    the run is inserting meets the unique index.
--
--    22023, as the RPC's date refusals and M7 I's last-date refusal: it
--    refuses a value the owner typed into a date field, the app shows it
--    inline on that field, and it carries the date the field must stay
--    before, as the app prints it ("Jan 1, 2027"): 'The date must be before
--    <date>, the date of the next entry this recurring expense adds.' M7's
--    23514 refusals lock the location, which the form never offers to edit.
--
-- Existing rows. The trigger fires only on a write. The guard below aborts
-- before anything changes if any entry already sits on or after its rule's
-- next_due_date, whatever the rule's state: the RPC and the generator never
-- create one, so only an owner's edit could have, and the apply then needs
-- the owner's call on those rows. Production had 1 expense (a maintenance
-- repair, no rule) on 2026-12-03 and the deployed app (main) has no
-- recurring expenses, so the count is expected to be 0.
--
-- Statements, in order:
--   1. Guard: entries dated on or after their rule's next_due_date.
--   2. expenses_check_recurrence_owner(): M7's body plus the date refusal (M),
--      and its comment.
--
-- Grants: CREATE OR REPLACE with an unchanged signature keeps the ACL of
-- expenses_check_recurrence_owner (no role); it is not restated, and nothing
-- else is granted or revoked.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. Guard: stop before any row changes (M)
-- -----------------------------------------------------------------------------
do $$
declare
  v_entries bigint;
begin
  select count(*)
    into v_entries
    from public.expenses e
    join public.expense_recurrences r on r.id = e.recurrence_id
   where e.expense_date >= r.next_due_date;

  if v_entries > 0 then
    raise exception 'expense entry date guard aborted: % entries of a recurring expense are dated on or after its next due date', v_entries;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. An entry stays before the dates its rule still adds (M)
-- -----------------------------------------------------------------------------
-- M7's body (as applied) with the rule lookup reading next_due_date, active
-- and end_date too, and the date refusal last, after the location rules, so
-- every M2 and M7 refusal still comes first with its own message. The rule
-- lookup needs SECURITY DEFINER for the same reason as in M2.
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
  v_rule_next     date;
  v_rule_active   boolean;
  v_rule_end      date;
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

  select r.owner_user_id, r.property_id, r.unit_id, r.next_due_date, r.active, r.end_date
    into v_rule_owner, v_rule_property, v_rule_unit, v_rule_next, v_rule_active, v_rule_end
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

  -- Its date stays before the occurrences a live rule still adds: from
  -- next_due_date on, every slot is the generator's (M).
  if new.expense_date is distinct from old.expense_date
     and v_found
     and v_rule_active
     and (v_rule_end is null or v_rule_next <= v_rule_end)
     and new.expense_date >= v_rule_next then
    raise exception 'The date must be before %, the date of the next entry this recurring expense adds.',
      to_char(v_rule_next, 'Mon FMDD, YYYY')
      using errcode = '22023',
        detail = 'expense_date of an expense with recurrence_id stays before its recurring expense''s next_due_date while the rule is active and not ended.';
  end if;

  return new;
end;
$function$;

comment on function public.expenses_check_recurrence_owner() is
  'BEFORE INSERT OR UPDATE on expenses (after trg_expenses_derive_and_check, by name): a non-null recurrence_id must reference a rule of the expense owner, and may not change to another rule (42501); a new entry must be on its rule''s property and unit, and an entry that keeps its rule changes unit only to null when its unit is deleted and property only when its unit moves (23514); an entry that keeps an active, not-ended rule may not change its date to the rule''s next_due_date or later (22023). Trigger-only; no role may execute it.';
