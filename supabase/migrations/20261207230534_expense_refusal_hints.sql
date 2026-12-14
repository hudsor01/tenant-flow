-- Expense refusal hints (phase 66.4, PR #1156 review cycle 7). Migration
-- M10, after M1 _expenses_any_property_cost, M2 _expense_recurrences,
-- M3 _expense_receipts, M4 _expense_readers, M5 _expense_rule_safety,
-- M6 _expense_lifecycle_safety, M7 _expense_invariants,
-- M8 _expense_entry_date_guard and M9 _expense_recurrence_bounds. It changes
-- none of those files.
--
-- Q. The forms show five date refusals on their date fields, and they found
--    each one by reading its English message: a prefix and suffix around a
--    date printed by to_char(..., 'Mon FMDD, YYYY'), or the whole message.
--    A reworded message, or a date printed another way, would have sent the
--    refusal to Sentry and the generic toast, with nothing failing at build
--    time. Each refusal now also carries a HINT the app reads instead: a
--    fixed token naming the refusal, then, for the three that name a date,
--    a colon and that date as YYYY-MM-DD. PostgREST returns it as the
--    error's hint. The tokens:
--      - expense_recurrence_first_date_cap (create_expense_recurrence: a
--        first date more than 12 months before the owner's day)
--      - expense_recurrence_last_date_order (create_expense_recurrence: a
--        last date before the first)
--      - expense_recurrence_last_date_before_entry:<date> (the rule check: a
--        last date before the latest entry the rule has added)
--      - expense_entry_not_before_next_entry:<date> (the entry check: an
--        entry moved to its running rule's next date or later)
--      - expense_entry_after_last_date:<date> (the entry check: an entry
--        moved past its rule's last date)
--
--    Each function is its latest applied body with only the HINT added:
--    create_expense_recurrence is M2's (no later migration replaced it),
--    expenses_check_recurrence_owner and expense_recurrences_check are M9's.
--    Every message, SQLSTATE, detail, condition and order is unchanged, so
--    the replay fixture's refusals and the parity test's message checks
--    hold. Signatures do not change, so CREATE OR REPLACE keeps each
--    function's OID, ACL and comment; this file drops, revokes and grants
--    nothing, writes no row and controls no transaction.
--
-- Rollout: apply before the client merge. The client that reads the hints
-- ships in the same PR; main's client reads neither message nor hint (the
-- forms are not on main), so there is no window.
--
-- After apply: md5(prosrc) of the three functions against this file and
-- their ACLs unchanged.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

create or replace function public.create_expense_recurrence(
  p_property_id uuid,
  p_unit_id uuid,
  p_category text,
  p_vendor_name text,
  p_amount numeric,
  p_description text,
  p_frequency text,
  p_start_date date,
  p_end_date date,
  p_today date default current_date
)
returns uuid
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_owner       uuid := (select auth.uid());
  v_today       date;
  v_step        integer;
  v_rule_id     uuid;
  v_vendor      text := nullif(btrim(p_vendor_name), '');
  v_description text := nullif(btrim(p_description), '');
  v_last        date;
  v_n           integer := 0;
  v_date        date;
begin
  if v_owner is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  -- QA 2026-11-28 B-01: a lapsed owner adds no records. This insert runs as
  -- postgres, past the RESTRICTIVE policy, so the check is made here, before
  -- anything else is read (start_lease_ledger precedent).
  perform public.assert_owner_can_write();

  -- The owner's day, bounded to the UTC day +/- 1 (66.3.1 DATE-01).
  v_today := public.owner_local_day(p_today);

  if p_start_date < (v_today - interval '12 months')::date then
    raise exception 'The first date can be at most 12 months ago.'
      using errcode = '22023',
        hint = 'expense_recurrence_first_date_cap';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'The last date must be on or after the first date.'
      using errcode = '22023',
        hint = 'expense_recurrence_last_date_order';
  end if;

  if not exists (
    select 1
      from public.properties p
     where p.id = p_property_id
       and p.owner_user_id = v_owner
       and p.status <> 'inactive'
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  -- The frequency CHECK refuses anything else when the rule is inserted.
  v_step := case p_frequency
              when 'monthly' then 1
              when 'quarterly' then 3
              when 'yearly' then 12
            end;

  insert into public.expense_recurrences (
    owner_user_id, property_id, unit_id, category, vendor_name, amount,
    description, frequency, start_date, end_date, next_due_date
  )
  values (
    v_owner, p_property_id, p_unit_id, p_category, v_vendor, p_amount,
    v_description, p_frequency, p_start_date, p_end_date, p_start_date
  )
  returning id into v_rule_id;

  -- Every occurrence from the first date up to the owner day (or the last
  -- date, if earlier). A first date in the future adds nothing.
  v_last := least(v_today, coalesce(p_end_date, v_today));
  loop
    v_date := public.expense_occurrence_date(p_start_date, v_step, v_n);
    exit when v_date > v_last;
    insert into public.expenses (
      owner_user_id, property_id, unit_id, category, vendor_name, amount,
      description, expense_date, recurrence_id, status
    )
    values (
      v_owner, p_property_id, p_unit_id, p_category, v_vendor, p_amount,
      v_description, v_date, v_rule_id, 'active'
    )
    on conflict (recurrence_id, expense_date) where recurrence_id is not null do nothing;
    v_n := v_n + 1;
  end loop;

  -- The first occurrence not created: the generator starts here. For a
  -- future first date it is the first date itself.
  update public.expense_recurrences
     set next_due_date = v_date
   where id = v_rule_id;

  return v_rule_id;
end;
$function$;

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
        detail = 'expense_date of an expense with recurrence_id stays before its recurring expense''s next_due_date while the rule is active and not ended.',
        hint = 'expense_entry_not_before_next_entry:' || to_char(v_rule_next, 'YYYY-MM-DD');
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
        detail = 'expense_date of an expense with recurrence_id stays on or before its recurring expense''s end_date.',
        hint = 'expense_entry_after_last_date:' || to_char(v_rule_end, 'YYYY-MM-DD');
  end if;

  return new;
end;
$function$;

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
          using errcode = '22023',
            hint = 'expense_recurrence_last_date_before_entry:' || to_char(v_last_added, 'YYYY-MM-DD');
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
