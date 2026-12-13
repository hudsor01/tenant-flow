-- Expense recurrence bounds (phase 66.4, PR #1156 review cycle 6). Migration
-- M9, after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers, M5 _expense_rule_safety,
-- M6 _expense_lifecycle_safety, M7 _expense_invariants and
-- M8 _expense_entry_date_guard. It changes none of those files; the two
-- functions it replaces, expenses_check_recurrence_owner and
-- expense_recurrences_check, start from their latest applied bodies (both
-- M8's).
--
-- P. The date limits of a recurring expense were written twice. M8's two
--    triggers decide them in SQL: the latest date an entry may move to (the
--    day before the rule's next_due_date while the rule still adds entries,
--    else the rule's end_date), and the earliest last date the rule may take
--    (the later of its last added occurrence and the latest date of its
--    entries). The edit forms showed the same limits by computing them again
--    in the app, from the rule's columns: the running condition, the
--    occurrence index and step, and the clamp of expense_occurrence_date,
--    each a copy that could drift from the trigger it mirrors, and the
--    entries' latest date read by a second query.
--
--    The database now hands the form the limits. Two helpers hold the
--    logic, the triggers call them, and one owner RPC returns what they
--    compute for a rule, so the form reads the same values the triggers
--    refuse by, by construction:
--      - expense_recurrence_running(active, end_date, next_due_date): the
--        rule still adds entries, active and not ended (no end_date, or
--        next_due_date on or before it). The generator's own condition, and
--        M8's "live rule".
--      - expense_recurrence_latest_entry_date(id, start_date, frequency,
--        next_due_date): the later of the last added occurrence (the
--        occurrence before next_due_date, with the generator's index
--        arithmetic and expense_occurrence_date; none while next_due_date
--        is still the first occurrence) and the latest expense_date of the
--        entries that reference the rule, soft-deleted ones included. NULL
--        when the rule has added nothing and has no entry.
--      - get_expense_recurrence_bounds(rule id): for a rule of the caller,
--        entry_latest_date (the latest date an entry may move to: the day
--        before next_due_date while running, else end_date, which may be
--        NULL), entry_bound ('next_entry' while running, 'last_date' when not
--        running with an end_date, else NULL: which refusal a later date
--        meets), entry_bound_date (the date that refusal names:
--        next_due_date, or end_date, or NULL) and latest_entry_date (the
--        helper's value; a new last date before it is refused). NULL for a
--        rule that is not the caller's or does not exist.
--
--    The triggers keep every refusal, message, SQLSTATE, detail and order
--    M8 gave them; only where the condition and the date are computed
--    moves. expenses_check_recurrence_owner's next-due refusal (M8 M) reads
--    expense_recurrence_running instead of its inline active and end_date
--    test, and expense_recurrences_check's last-date refusal (M8 N) reads
--    expense_recurrence_latest_entry_date instead of its inline occurrence
--    arithmetic and entries' max. generate_recurring_expenses keeps its own
--    inline condition (its WHERE reads the rule columns over a batch), and
--    is not replaced here.
--
--    The helpers are SECURITY INVOKER and no client may execute them: their
--    callers are the two triggers and the RPC, all SECURITY DEFINER, so they
--    run as the functions' owner and read every entry of the rule, whatever
--    RLS would show, as M8's inline queries did. The RPC refuses a call with
--    no session (42501, 'Access denied', as the other owner RPCs) and reads
--    only a rule whose owner_user_id is the caller's auth.uid(), so another
--    owner's rule id answers NULL, the same as a missing one.
--
-- Existing rows. No row is written, and no check is added or tightened: the
-- triggers refuse exactly what M8's did. So there is no guard block.
--
-- Statements, in order:
--   1. expense_recurrence_running(boolean, date, date), its grants and its
--      comment.
--   2. expense_recurrence_latest_entry_date(uuid, date, text, date), its
--      grants and its comment.
--   3. expenses_check_recurrence_owner(): M8's body with the next-due
--      refusal reading expense_recurrence_running, and its comment.
--   4. expense_recurrences_check(): M8's body with the last-date refusal
--      reading expense_recurrence_latest_entry_date, and its comment.
--   5. get_expense_recurrence_bounds(uuid), its grants and its comment.
--
-- Grants: both helpers revoke all from PUBLIC, anon and authenticated (no
-- client grant, as expense_occurrence_date). get_expense_recurrence_bounds
-- revokes all from PUBLIC, anon and authenticated, then grants EXECUTE to
-- authenticated. CREATE OR REPLACE with unchanged signatures keeps the ACLs of
-- expenses_check_recurrence_owner and expense_recurrences_check (no role);
-- neither is restated.
--
-- Applied only through the owner-gated MCP apply_migration, after the owner
-- has read this file; then renamed to production's version. This file stays
-- pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. A rule still adds entries
-- -----------------------------------------------------------------------------
-- Active and not ended: no end_date, or next_due_date on or before it. NULL
-- in, NULL out, as the inline test it replaces (a caller's IF reads NULL as
-- false).
create function public.expense_recurrence_running(
  p_active boolean,
  p_end_date date,
  p_next_due_date date
)
  returns boolean
  language sql
  immutable
  set search_path = ''
as $function$
  select p_active and (p_end_date is null or p_next_due_date <= p_end_date)
$function$;

-- Called only by the SECURITY DEFINER functions below (as their owner); no
-- client grant.
revoke all on function public.expense_recurrence_running(boolean, date, date) from public, anon, authenticated;

comment on function public.expense_recurrence_running(boolean, date, date) is
  'Whether a recurring expense rule still adds entries: active, and no end_date or next_due_date on or before it (the generator''s condition). Read by expenses_check_recurrence_owner and get_expense_recurrence_bounds. No client grant.';

-- -----------------------------------------------------------------------------
-- 2. The latest date of an entry a rule has added
-- -----------------------------------------------------------------------------
-- M8's expense_recurrences_check arithmetic, moved here unchanged: the
-- occurrence index of next_due_date is whole months from the first date's
-- month divided by the step, and every occurrence before it has been added,
-- so the last added one is index - 1 (none while the index is below 1). Then
-- the latest expense_date of the entries that still reference the rule,
-- soft-deleted ones included; greatest() ignores a NULL.
create function public.expense_recurrence_latest_entry_date(
  p_recurrence_id uuid,
  p_start_date date,
  p_frequency text,
  p_next_due_date date
)
  returns date
  language plpgsql
  stable
  set search_path = ''
as $function$
declare
  v_step       integer;
  v_n          integer;
  v_last_added date;
begin
  v_step := case p_frequency
              when 'monthly' then 1
              when 'quarterly' then 3
              when 'yearly' then 12
            end;
  v_n := ((extract(year from p_next_due_date)::integer
           - extract(year from p_start_date)::integer) * 12
          + extract(month from p_next_due_date)::integer
          - extract(month from p_start_date)::integer) / v_step;
  if v_n >= 1 then
    v_last_added := public.expense_occurrence_date(p_start_date, v_step, v_n - 1);
  end if;
  select greatest(v_last_added, max(e.expense_date))
    into v_last_added
    from public.expenses e
   where e.recurrence_id = p_recurrence_id;
  return v_last_added;
end;
$function$;

-- Called only by the SECURITY DEFINER functions below (as their owner); no
-- client grant.
revoke all on function public.expense_recurrence_latest_entry_date(uuid, date, text, date) from public, anon, authenticated;

comment on function public.expense_recurrence_latest_entry_date(uuid, date, text, date) is
  'The date of the latest entry a recurring expense rule has added: the later of its last added occurrence (the occurrence before next_due_date, expense_occurrence_date) and the latest expense_date of the expenses referencing it, soft-deleted ones included; NULL when it has added nothing and has no entry. A new end_date before it is refused. Read by expense_recurrences_check and get_expense_recurrence_bounds. No client grant.';

-- -----------------------------------------------------------------------------
-- 3. An entry stays before the dates its rule still adds and on or before
--    its rule's last date
-- -----------------------------------------------------------------------------
-- M8's body (as applied) with the next-due refusal's rule condition read from
-- expense_recurrence_running instead of written inline. Every refusal, its
-- message, SQLSTATE and detail, and their order are M8's. The rule lookup
-- needs SECURITY DEFINER for the same reason as in M2.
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
     and public.expense_recurrence_running(v_rule_active, v_rule_end, v_rule_next)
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
-- 4. A rule's last date is not before an entry's date
-- -----------------------------------------------------------------------------
-- M8's body (as applied) with the last-date refusal's date read from
-- expense_recurrence_latest_entry_date instead of computed inline (the same
-- occurrence arithmetic and the same max over the entries, soft-deleted ones
-- included). The helper runs as this function's owner (SECURITY DEFINER), so
-- it reads every entry, whatever RLS would show. A NULL date (no occurrence,
-- no entry) refuses nothing.
create or replace function public.expense_recurrences_check()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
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
      -- The later of the last added occurrence and the latest date of an
      -- entry the rule has added, wherever the owner has moved it since
      -- (N); a soft-deleted entry counts too.
      v_last_added := public.expense_recurrence_latest_entry_date(old.id, old.start_date, old.frequency, old.next_due_date);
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

-- -----------------------------------------------------------------------------
-- 5. get_expense_recurrence_bounds: the owner RPC
-- -----------------------------------------------------------------------------
-- The caller is auth.uid() (no p_user_id): a call with no session is refused
-- (42501), and a rule that is not the caller's answers NULL, as a missing one
-- does. Every
-- value comes from the two helpers the triggers read, so the form's limits
-- are the triggers' by construction. Dates are JSON strings (YYYY-MM-DD).
create function public.get_expense_recurrence_bounds(p_recurrence_id uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public
as $function$
declare
  v_owner     uuid := (select auth.uid());
  v_start     date;
  v_frequency text;
  v_next      date;
  v_active    boolean;
  v_end       date;
  v_running   boolean;
begin
  if v_owner is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  select r.start_date, r.frequency, r.next_due_date, r.active, r.end_date
    into v_start, v_frequency, v_next, v_active, v_end
    from public.expense_recurrences r
   where r.id = p_recurrence_id
     and r.owner_user_id = v_owner;
  if not found then
    return null;
  end if;

  v_running := public.expense_recurrence_running(v_active, v_end, v_next);

  return jsonb_build_object(
    'entry_latest_date', case when v_running then v_next - 1 else v_end end,
    'entry_bound', case
                     when v_running then 'next_entry'
                     when v_end is not null then 'last_date'
                   end,
    'entry_bound_date', case when v_running then v_next else v_end end,
    'latest_entry_date', public.expense_recurrence_latest_entry_date(p_recurrence_id, v_start, v_frequency, v_next)
  );
end;
$function$;

revoke all on function public.get_expense_recurrence_bounds(uuid) from public, anon, authenticated;
grant execute on function public.get_expense_recurrence_bounds(uuid) to authenticated;

comment on function public.get_expense_recurrence_bounds(uuid) is
  'Owner RPC (66.4-22): the date limits of the caller''s (auth.uid()) recurring expense rule, as its triggers enforce them, from the same helpers: entry_latest_date, the latest date an entry may move to (the day before next_due_date while the rule still adds entries, else end_date, possibly null); entry_bound, the refusal a later date meets (next_entry, last_date or null); entry_bound_date, the date that refusal names (next_due_date, end_date or null); latest_entry_date, the date a new end_date may not precede (expense_recurrence_latest_entry_date, null when the rule has added nothing). Null for a rule that is not the caller''s. No caller: 42501. authenticated-executable.';
