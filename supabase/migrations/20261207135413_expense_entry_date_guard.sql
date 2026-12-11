-- Expense entry date guard (phase 66.4, PR #1156 review cycle 5). Migration
-- M8, after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers, M5 _expense_rule_safety,
-- M6 _expense_lifecycle_safety and M7 _expense_invariants. It changes none of
-- those files; the two functions it replaces, expenses_check_recurrence_owner
-- and expense_recurrences_check, start from their latest applied bodies (both
-- M7's).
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
--        generator's. Their entries stay bounded by the rule's last date
--        (O).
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
-- N. A rule's last date could fall before an entry the owner had moved.
--    M7 I refuses a new end_date before the latest entry a rule has added,
--    but it reads that entry's date from the schedule (the occurrence before
--    next_due_date), not from the entries. An owner may move an entry's date
--    (M allows any date before next_due_date), so an entry moved after the
--    last occurrence, into the gap before next_due_date, could then sit after
--    a last date set between the two: an entry counted after its rule's own
--    last date, which is what M7 I exists to refuse.
--
--    expense_recurrences_check now compares the new end_date with the later
--    of the last added occurrence and the latest expense_date of the entries
--    that still reference the rule. Same condition (an UPDATE that sets
--    end_date to a new non-null value), same 22023 and same message, with
--    whichever date is later: 'The last date must be on or after <date>, the
--    date of the last entry already added.' The occurrence still counts when
--    every entry was moved earlier or deleted (the slot was added, and the
--    unique index keeps a soft-deleted one), and a rule with no occurrence
--    and no entry is still left to expense_recurrences_dates_check.
--
--    A soft-deleted entry (status inactive) counts too. It is still the
--    rule's entry (its row keeps the slot, so the generator never re-creates
--    it), the owner can set its status back with an UPDATE, which no check
--    refuses, and it would then be counted after the last date; and M7 I's
--    occurrence bound already counts a soft-deleted occurrence, so the date
--    the message names may already be one the owner deleted. An entry whose
--    link was cleared no longer references the rule and does not count (it
--    is a one-off). The max reads the (recurrence_id, expense_date) unique
--    index.
--
-- O. An entry could move after its rule's last date.
--    M bounds only a live rule's entries, so an entry of a stopped or ended
--    rule could take any later date, past an end_date already set: the same
--    entry counted after its rule's last date, reached from the entry side.
--    expenses_check_recurrence_owner now also refuses, for every role and
--    every rule state (active, stopped, ended), an UPDATE that changes the
--    expense_date of an entry that keeps its rule to a date after the rule's
--    non-null end_date. A rule with no end_date refuses nothing here (the
--    comparison with NULL is NULL). With N, no entry is ever dated after its
--    rule's last date, whichever side moves.
--
--    22023, as M, with its own words and the last date as the app prints it:
--    'The date must be on or before <date>, the last date of this recurring
--    expense.' It runs after M's refusal on purpose: both apply only to a
--    live rule with a last date (a date after end_date is then also on or
--    after next_due_date, which is on or before end_date), and M's names the
--    tighter bound; O's would send the owner to a date between next_due_date
--    and end_date, which M then refuses.
--
-- Existing rows. Both are triggers and fire only on a write. The guard below
-- aborts before anything changes if any entry already sits on or after its
-- rule's next_due_date, whatever the rule's state (M: the RPC and the
-- generator never create one, so only an owner's edit could have), or if any
-- rule's end_date is already before the latest date of an entry referencing
-- it (N; M7's guard already refused one before the last added occurrence).
-- That second count is also O's: a rule whose end_date is before its latest
-- entry's date is exactly a rule with an entry dated after its end_date, so
-- one count covers both.
-- The apply then needs the owner's call on those rows. Production had 1
-- expense (a maintenance repair, no rule) on 2026-12-03 and the deployed app
-- (main) has no recurring expenses, so both counts are expected to be 0.
--
-- Statements, in order:
--   1. Guard: entries dated on or after their rule's next_due_date (M), and
--      rules with an entry dated after their last date (N, O).
--   2. expenses_check_recurrence_owner(): M7's body plus the two date
--      refusals (M, then O), and its comment.
--   3. expense_recurrences_check(): M7's body with the last-date refusal
--      reading the entries' dates too (N), and its comment.
--
-- Grants: CREATE OR REPLACE with unchanged signatures keeps the ACLs of
-- expenses_check_recurrence_owner and expense_recurrences_check (no role);
-- neither is restated, and nothing else is granted or revoked.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. Guard: stop before any row changes (M, N, O)
-- -----------------------------------------------------------------------------
do $$
declare
  v_entries bigint;
  v_rules   bigint;
begin
  select count(*)
    into v_entries
    from public.expenses e
    join public.expense_recurrences r on r.id = e.recurrence_id
   where e.expense_date >= r.next_due_date;

  select count(*)
    into v_rules
    from public.expense_recurrences r
   where r.end_date is not null
     and r.end_date < (select max(e.expense_date)
                         from public.expenses e
                        where e.recurrence_id = r.id);

  if v_entries > 0 then
    raise exception 'expense entry date guard aborted: % entries of a recurring expense are dated on or after its next due date', v_entries;
  end if;

  if v_rules > 0 then
    raise exception 'expense entry date guard aborted: % recurring expenses have an entry dated after their last date', v_rules;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. An entry stays before the dates its rule still adds (M) and on or
--    before its rule's last date (O)
-- -----------------------------------------------------------------------------
-- M7's body (as applied) with the rule lookup reading next_due_date, active
-- and end_date too, and the two date refusals last (M, then O), after the
-- location rules, so every M2 and M7 refusal still comes first with its own
-- message. The rule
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

  -- Nor after its rule's last date, whatever the rule's state (O). A NULL
  -- end_date refuses nothing. After M's refusal: when both apply, M's names
  -- the tighter bound.
  if new.expense_date is distinct from old.expense_date
     and v_found
     and new.expense_date > v_rule_end then
    raise exception 'The date must be on or before %, the last date of this recurring expense.',
      to_char(v_rule_end, 'Mon FMDD, YYYY')
      using errcode = '22023',
        detail = 'expense_date of an expense with recurrence_id stays on or before its recurring expense''s end_date.';
  end if;

  return new;
end;
$function$;

comment on function public.expenses_check_recurrence_owner() is
  'BEFORE INSERT OR UPDATE on expenses (after trg_expenses_derive_and_check, by name): a non-null recurrence_id must reference a rule of the expense owner, and may not change to another rule (42501); a new entry must be on its rule''s property and unit, and an entry that keeps its rule changes unit only to null when its unit is deleted and property only when its unit moves (23514); an entry that keeps an active, not-ended rule may not change its date to the rule''s next_due_date or later (22023), and an entry that keeps any rule may not change its date to after the rule''s end_date (22023). Trigger-only; no role may execute it.';

-- -----------------------------------------------------------------------------
-- 3. A rule's last date is not before an entry's date (N)
-- -----------------------------------------------------------------------------
-- M7's body (as applied) with the last-date refusal moved out of the
-- occurrence branch: the occurrence (when the rule has added one) and then
-- the entries' latest date set v_last_added, and the refusal reads it.
-- greatest() ignores a NULL, so with no occurrence and no entry v_last_added
-- stays NULL and nothing is refused. The entries are read as the function's
-- owner (SECURITY DEFINER), all of them, whatever RLS would show.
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
      end if;
      -- The latest date of an entry the rule has added, wherever the owner
      -- has moved it since (N); a soft-deleted entry counts too.
      select greatest(v_last_added, max(e.expense_date))
        into v_last_added
        from public.expenses e
       where e.recurrence_id = old.id;
      if new.end_date < v_last_added then
        raise exception 'The last date must be on or after %, the date of the last entry already added.',
          to_char(v_last_added, 'Mon FMDD, YYYY')
          using errcode = '22023';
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
  'BEFORE INSERT OR UPDATE on expense_recurrences: refuses a restart of a stopped rule (42501), an end_date that would make an ended rule produce again (42501), a new end_date before the latest entry the rule has added, the later of its last added occurrence and the latest expense_date of its entries, soft-deleted ones included (22023), a property not owned by the rule owner (42501), a unit not on the property (23514) and an active rule on a soft-deleted unit (23514). Trigger-only; no role may execute it.';
