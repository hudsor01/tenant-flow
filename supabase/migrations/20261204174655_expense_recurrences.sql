-- Recurring expenses (phase 66.4, EXP-03; D-09..D-13, C-2, C-8).
--
-- An owner records a cost that repeats (a mortgage payment, an insurance
-- premium, a tax bill) once, as a rule, and its entries appear without
-- retyping. A rule lives in expense_recurrences (D-09); each entry it makes is
-- an ordinary row of public.expenses with recurrence_id set, which the owner
-- can edit or soft-delete one by one.
--
-- Entries are created when due, never ahead (D-10): no report counts a cost
-- that has not happened. Two paths create them, and both insert with
-- ON CONFLICT (recurrence_id, expense_date) DO NOTHING against a unique slot
-- (D-11), so a re-run adds nothing and a soft-deleted entry (which keeps its
-- slot) is never re-created:
--   1. create_expense_recurrence (owner RPC) inserts the rule and every
--      occurrence from its first date up to the owner's day, bounded by
--      owner_local_day as the 66.3.1 owner RPCs are (D-12). The first date may
--      be at most 12 months back, so one call cannot write years of rows.
--   2. generate_recurring_expenses (pg_cron, 05:15 UTC daily) inserts each
--      due occurrence from the rule's next_due_date up to the UTC day. It
--      never starts from start_date, so an entry the owner hard-deleted or
--      re-dated is not brought back.
-- Occurrence dates use generate_lease_rent_charges' clamp (D-13): the first
-- date's day of the month, capped at each month's last day, computed from the
-- first date every time, never chained (01-31 monthly is 02-28, 03-31).
--
-- C-2 (replaces D-14): the generator does NOT skip lapsed owners.
-- owner_can_write() reads auth.uid(), which is NULL under pg_cron, so a skip
-- on it would generate nothing for anyone; generate_rent_charges does not skip
-- lapsed owners either. The cost really occurred, the proxy already keeps a
-- lapsed owner out of the app, and the RESTRICTIVE insert policy applies to
-- authenticated, not to the postgres role the cron runs as. The generator
-- skips stopped rules, rules past their last date and rules on a
-- soft-deleted property; anonymize_deleted_user stops a departing owner's
-- rules.
--
-- C-8: authenticated loses INSERT on expense_recurrences, so the RPC (which
-- enforces the 12-month cap and the catch-up) is the only insert path, and
-- may UPDATE only amount, vendor_name, category, description, unit_id,
-- end_date and active. frequency, start_date, next_due_date, owner_user_id and
-- property_id are fixed for the client: an edit affects only future entries
-- by construction, and a new schedule means stopping the rule and adding a
-- new one. A stopped rule cannot be restarted (a trigger refuses it for every
-- role, UI-14).
--
-- The UTC day is deliberate (66.3.1 DATE-03): at 05:15 UTC it is 23:15 the
-- previous evening in Central time, so an entry can appear up to one evening
-- early for a Central owner, as rent charges do. Its expense_date is the
-- occurrence date, never the run day.
--
-- Cron slot: 05:15 UTC was free on 2026-12-03 (select jobname, schedule from
-- cron.job); it follows generate-rent-charges at 05:00 and precedes the 06:00
-- and 06:30 reminder jobs.
--
-- Depends on _expenses_any_property_cost.sql (M1), which added
-- expenses.owner_user_id, property_id, unit_id, category and recurrence_id
-- (the column only; this file adds its FK and unique index).
--
-- Applied only through the owner-gated MCP apply_migration (plan 13), after
-- the owner has read this file; then renamed to production's version. This
-- file stays pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. The rules table (D-09)
-- -----------------------------------------------------------------------------
create table public.expense_recurrences (
  id            uuid primary key default gen_random_uuid(),
  -- Deleting the owner or the property deletes the rule (its entries go with
  -- the owner or property through expenses' own cascades).
  owner_user_id uuid not null references public.users(id) on delete cascade,
  property_id   uuid not null references public.properties(id) on delete cascade,
  -- Optional unit; a hard-deleted unit leaves a whole-property rule.
  unit_id       uuid references public.units(id) on delete set null,
  -- The same 15 slugs as expenses_category_check; the list lives in
  -- supabase/functions/_shared/expense-categories.ts and
  -- src/lib/__tests__/expense-categories-parity.test.ts fails if they drift.
  category      text not null
                constraint expense_recurrences_category_check check (category in (
                  'advertising',
                  'travel',
                  'cleaning_maintenance',
                  'commissions',
                  'insurance',
                  'legal_professional',
                  'management_fees',
                  'mortgage_interest',
                  'other_interest',
                  'repairs',
                  'supplies',
                  'property_tax',
                  'utilities',
                  'hoa',
                  'other'
                )),
  -- The payee, copied to each entry's vendor_name.
  vendor_name   text,
  -- Dollars, as expenses.amount; refunds and credits are out of scope.
  amount        numeric(10,2) not null
                constraint expense_recurrences_amount_positive_check check (amount > 0),
  description   text,
  frequency     text not null
                constraint expense_recurrences_frequency_check
                check (frequency in ('monthly', 'quarterly', 'yearly')),
  -- The first occurrence; its day of the month anchors every later one.
  start_date    date not null,
  -- Optional last date: no occurrence after it is created.
  end_date      date,
  -- The next occurrence not yet created; written only by the RPC and the
  -- generator (no client UPDATE grant).
  next_due_date date not null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint expense_recurrences_dates_check
    check (end_date is null or end_date >= start_date)
);

comment on table public.expense_recurrences is
  'Recurring expense rules (66.4 EXP-03, D-09). Each due occurrence becomes an ordinary expenses row with recurrence_id set, created when due and never ahead: by create_expense_recurrence (catch-up to the owner day, first date at most 12 months back) and by the 05:15 UTC generate_recurring_expenses cron (from next_due_date). Clients cannot insert rules or change frequency, start_date, next_due_date, owner or property (C-8), and cannot restart a stopped rule.';

alter table public.expense_recurrences enable row level security;

-- One policy per operation, to authenticated only (anon has no access), on
-- the owner column (D-07).

-- SELECT: an owner reads only their own rules.
create policy expense_recurrences_select_owner on public.expense_recurrences
  for select to authenticated
  using (owner_user_id = (select auth.uid()));
comment on policy expense_recurrences_select_owner on public.expense_recurrences is
  'An owner reads only their own recurring expense rules.';

-- INSERT: inert while authenticated holds no INSERT privilege (C-8, below);
-- kept so the table follows the owner-table pattern if that ever changes.
create policy expense_recurrences_insert_owner on public.expense_recurrences
  for insert to authenticated
  with check (owner_user_id = (select auth.uid()));
comment on policy expense_recurrences_insert_owner on public.expense_recurrences is
  'An owner inserts only rules whose owner_user_id is the caller. authenticated holds no INSERT privilege: create_expense_recurrence is the only insert path.';

-- UPDATE: only the caller's rules, and they stay the caller's.
create policy expense_recurrences_update_owner on public.expense_recurrences
  for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));
comment on policy expense_recurrences_update_owner on public.expense_recurrences is
  'An owner updates only their own rules, and only the columns granted to authenticated.';

-- DELETE: only the caller's rules. Their entries stay (recurrence_id is set
-- to null, D-12).
create policy expense_recurrences_delete_owner on public.expense_recurrences
  for delete to authenticated
  using (owner_user_id = (select auth.uid()));
comment on policy expense_recurrences_delete_owner on public.expense_recurrences is
  'An owner deletes only their own rules; the entries they generated are kept.';

-- A lapsed owner adds no records (QA 2026-11-28 B-01), as on every owner data
-- table (20261129032703_owner_writes_require_active_plan.sql). The RPC inserts
-- as postgres, past this policy, so it calls assert_owner_can_write() itself.
create policy expense_recurrences_insert_requires_active_plan on public.expense_recurrences
  as restrictive for insert to authenticated
  with check ((select public.assert_owner_can_write()));
comment on policy expense_recurrences_insert_requires_active_plan on public.expense_recurrences is
  'RESTRICTIVE: a lapsed owner adds no recurring expense rule (assert_owner_can_write raises 42501, hint subscription_inactive).';

-- C-8: create_expense_recurrence is the only insert path (it enforces the
-- 12-month cap and the catch-up), and the client may edit only the fields
-- that change future entries. frequency and start_date are fixed (stop the
-- rule and add a new one); next_due_date, owner_user_id and property_id are
-- written only by the RPC and the generator. Precedent: the users and leases
-- column grants (20260710070223).
revoke insert, update on public.expense_recurrences from authenticated;
grant update (amount, vendor_name, category, description, unit_id, end_date, active)
  on public.expense_recurrences to authenticated;

-- The list reads by owner; the generator reads active rules by next due date.
-- The property and unit indexes cover their foreign keys' cascades.
create index idx_expense_recurrences_owner on public.expense_recurrences (owner_user_id);
create index idx_expense_recurrences_due on public.expense_recurrences (next_due_date) where active;
create index idx_expense_recurrences_property on public.expense_recurrences (property_id);
create index idx_expense_recurrences_unit on public.expense_recurrences (unit_id);

-- -----------------------------------------------------------------------------
-- 2. updated_at
-- -----------------------------------------------------------------------------
create trigger set_expense_recurrences_updated_at
  before update on public.expense_recurrences
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Check every rule write
-- -----------------------------------------------------------------------------
-- a. A stopped rule cannot be restarted, by any role (UI-14 in the database):
--    its next_due_date may be far behind, and a restart would back-fill every
--    occurrence in between at the next cron run.
-- b. The property must be owned by the rule's owner (42501), for the RPC, the
--    generator and a postgres write alike.
-- c. A unit must be on the rule's property (23514).
-- d. An UPDATE that keeps property_id when that property no longer exists
--    returns the row unchecked, so no write made during a property hard
--    delete can fail the delete with 42501 from b. Today no write reaches
--    it: Postgres queues the units FK's set null behind every first-level
--    action of the delete, so this table's property cascade has already
--    deleted the rule. The return keeps that so if a later trigger writes a
--    rule during the delete. Outside a delete the FK guarantees the property
--    exists; an INSERT or an UPDATE that changes property_id gets b and c.
-- SECURITY DEFINER so the property and unit can be read whatever RLS allows
-- the caller; it compares with NEW.owner_user_id, never the caller.
create function public.expense_recurrences_check()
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

-- Trigger-only: Postgres checks EXECUTE on a trigger function only when the
-- trigger is created, so no role needs it and nobody can call it over RPC.
revoke all on function public.expense_recurrences_check() from public, anon, authenticated;

comment on function public.expense_recurrences_check() is
  'BEFORE INSERT OR UPDATE on expense_recurrences: refuses a restart of a stopped rule (42501), a property not owned by the rule owner (42501) and a unit not on the property (23514). Trigger-only; no role may execute it.';

create trigger trg_expense_recurrences_check
  before insert or update on public.expense_recurrences
  for each row
  execute function public.expense_recurrences_check();

-- -----------------------------------------------------------------------------
-- 4. expenses.recurrence_id: the link and the occurrence slot (D-11, D-12)
-- -----------------------------------------------------------------------------
-- Deleting a rule keeps its entries as one-off expenses (D-12).
alter table public.expenses
  add constraint expenses_recurrence_id_fkey
    foreign key (recurrence_id) references public.expense_recurrences(id) on delete set null;

-- One entry per rule per date. Both creating paths insert with
-- ON CONFLICT (recurrence_id, expense_date) WHERE recurrence_id IS NOT NULL
-- DO NOTHING, so a re-run adds nothing, and a soft-deleted entry (status
-- inactive) keeps its slot, so it is never re-created. Not filtered on status
-- on purpose. Also the recurrence_id index (D-06) and the FK's covering index.
create unique index expenses_recurrence_date_key
  on public.expenses (recurrence_id, expense_date) where recurrence_id is not null;

-- -----------------------------------------------------------------------------
-- 5. An expense links only to its own owner's rule
-- -----------------------------------------------------------------------------
-- The attack it stops: owner B inserting an expense with owner A's
-- recurrence_id on the date of A's next occurrence would hold that slot, and
-- the generator's ON CONFLICT DO NOTHING would then silently skip A's entry.
-- So a non-null recurrence_id must reference a rule of the row's owner
-- (42501), and an UPDATE may not move an entry from one rule to another
-- (42501); clearing it (set null, also the FK's ON DELETE action) is allowed.
-- BEFORE INSERT OR UPDATE, not OF recurrence_id: an INSERT must be checked
-- too, and the body returns at once when recurrence_id is null.
-- Postgres fires same-timing row triggers in name order:
-- trg_expenses_recurrence_owner_check sorts after
-- trg_expenses_derive_and_check (M1), so owner_user_id has already been
-- derived when this runs. A recurrence_id with no rule is left to the FK
-- (23503).
create function public.expenses_check_recurrence_owner()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_rule_owner uuid;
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

  select r.owner_user_id
    into v_rule_owner
    from public.expense_recurrences r
   where r.id = new.recurrence_id;

  if found and v_rule_owner is distinct from new.owner_user_id then
    raise exception 'Access denied'
      using errcode = '42501',
        detail = 'recurrence_id must reference a recurring expense of the expense owner (owner_user_id).';
  end if;

  return new;
end;
$function$;

revoke all on function public.expenses_check_recurrence_owner() from public, anon, authenticated;

comment on function public.expenses_check_recurrence_owner() is
  'BEFORE INSERT OR UPDATE on expenses (after trg_expenses_derive_and_check, by name): a non-null recurrence_id must reference a rule of the expense owner, and may not change to another rule (42501). Trigger-only; no role may execute it.';

create trigger trg_expenses_recurrence_owner_check
  before insert or update on public.expenses
  for each row
  execute function public.expenses_check_recurrence_owner();

-- -----------------------------------------------------------------------------
-- 6. Occurrence dates (D-13)
-- -----------------------------------------------------------------------------
-- The n-th occurrence (n >= 0) of a rule anchored on p_start, every
-- p_step_months months (1, 3 or 12). The clamp of generate_lease_rent_charges:
-- the anchor day, capped at the month's last day, computed from the start
-- every time and never chained. 2026-01-31 monthly gives 2026-01-31,
-- 2026-02-28, 2026-03-31, 2026-04-30 (never 03-28). p_start is cast to
-- timestamp (without time zone) so the result never depends on the session
-- TimeZone, which an immutable function must not read.
create function public.expense_occurrence_date(p_start date, p_step_months integer, p_n integer)
  returns date
  language sql
  immutable
  set search_path = ''
as $function$
  select (date_trunc('month', p_start::timestamp)
           + make_interval(months => p_n * p_step_months))::date
         + (least(
              extract(day from p_start)::integer,
              extract(day from (date_trunc('month', p_start::timestamp)
                + make_interval(months => p_n * p_step_months + 1)
                - interval '1 day'))::integer
            ) - 1)
$function$;

-- Called only by the two SECURITY DEFINER functions below (as postgres) and
-- by the replay as postgres; no client grant.
revoke all on function public.expense_occurrence_date(date, integer, integer) from public, anon, authenticated;

comment on function public.expense_occurrence_date(date, integer, integer) is
  'The p_n-th (from 0) occurrence date of a rule anchored on p_start every p_step_months months: the anchor day capped at the month''s last day, computed from p_start every time (D-13, the generate_lease_rent_charges clamp). 2026-01-31 monthly: 01-31, 02-28, 03-31, 04-30. No client grant.';

-- -----------------------------------------------------------------------------
-- 7. create_expense_recurrence: the owner RPC (D-12)
-- -----------------------------------------------------------------------------
-- The caller is auth.uid() (no p_user_id). Order of refusals: no caller
-- (42501), a lapsed plan (42501, hint subscription_inactive), a first date
-- more than 12 months before the owner day (22023), a last date before the
-- first (22023), a property that is not the caller's or is soft-deleted
-- (42501). A unit off the property is refused by
-- trg_expense_recurrences_check (23514), and every inserted entry is checked
-- again by the expenses triggers.
create function public.create_expense_recurrence(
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
      using errcode = '22023';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'The last date must be on or after the first date.'
      using errcode = '22023';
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

revoke all on function public.create_expense_recurrence(uuid, uuid, text, text, numeric, text, text, date, date, date) from public, anon, authenticated;
grant execute on function public.create_expense_recurrence(uuid, uuid, text, text, numeric, text, text, date, date, date) to authenticated;

comment on function public.create_expense_recurrence(uuid, uuid, text, text, numeric, text, text, date, date, date) is
  'Owner RPC (66.4 D-12): creates a recurring expense rule for the caller (auth.uid()) and every occurrence from p_start_date up to the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-01), then sets next_due_date to the first occurrence after it. Refuses a lapsed plan (42501, hint subscription_inactive), a first date more than 12 months back (22023), a last date before the first (22023) and a property that is not the caller''s or is soft-deleted (42501). The only insert path for rules (C-8). authenticated-executable.';

-- -----------------------------------------------------------------------------
-- 8. generate_recurring_expenses: the daily cron (D-10, D-11, C-2)
-- -----------------------------------------------------------------------------
-- Due rules: active, next_due_date reached, next_due_date within the last
-- date, property not soft-deleted. Lapsed owners are not skipped (C-2, see
-- the header). Batches of 10000, locked with SKIP LOCKED so an overlapping
-- run never handles a rule twice. For each rule, the occurrences from
-- next_due_date (never from start_date) up to the UTC day, then
-- next_due_date moves to the first occurrence not created. Returns the
-- number of entries actually inserted (a slot already held, including by a
-- soft-deleted entry, counts 0).
create function public.generate_recurring_expenses()
returns integer
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_rule     public.expense_recurrences;
  v_step     integer;
  v_last     date;
  v_n        integer;
  v_date     date;
  v_rows     integer;
  v_inserted integer := 0;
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
        v_inserted := v_inserted + v_rows;
      end if;
      v_n := v_n + 1;
    end loop;

    update public.expense_recurrences
       set next_due_date = v_date
     where id = v_rule.id;
  end loop;

  return v_inserted;
end;
$function$;

comment on function public.generate_recurring_expenses() is
  'pg_cron job (05:15 UTC daily, after generate-rent-charges at 05:00): inserts each due occurrence of every active recurring expense rule as an expenses row, from next_due_date (never start_date) up to the UTC day (66.3.1 DATE-03) and the rule''s end_date, then advances next_due_date. Skips stopped rules, rules past end_date and rules on soft-deleted properties; does not skip lapsed owners (C-2). Idempotent via the (recurrence_id, expense_date) unique index + on conflict do nothing, so a deleted entry is never re-created. Batches of 10000 with FOR UPDATE SKIP LOCKED. service_role-only. Returns the count inserted.';

-- service_role-only: an owner must never call this to fabricate entries.
revoke all on function public.generate_recurring_expenses() from public, anon, authenticated;
grant execute on function public.generate_recurring_expenses() to service_role;

-- -----------------------------------------------------------------------------
-- 9. Register the pg_cron schedule (idempotent: replaces any job of the name)
-- -----------------------------------------------------------------------------
-- 05:15 UTC daily: after generate-rent-charges (05:00), clear of the
-- 03:00-04:00 retention sweeps and the 06:00/06:30 reminder jobs. A named
-- function call only (CLAUDE.md: never inline SQL in a cron command).
select cron.schedule('generate-recurring-expenses', '15 5 * * *', $$select public.generate_recurring_expenses()$$);

-- -----------------------------------------------------------------------------
-- 10. Account deletion stops the departing owner's rules (C-2, Pitfall 10)
-- -----------------------------------------------------------------------------
-- The body is production's (pg_get_functiondef, captured 2026-12-03 in
-- .planning/phases/66.4-record-any-expense/prod-baseline/), plus one
-- statement after the properties update: the owner's rules stop, so the cron
-- writes nothing more for an anonymized account. The expenses themselves are
-- kept, like the rent ledger (CLAUDE.md GDPR). CREATE OR REPLACE with the
-- same signature keeps production's grants as they are; none are restated.
create or replace function public.anonymize_deleted_user(p_user_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_has_active_leases boolean;
begin
  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception 'user % not found', p_user_id;
  end if;

  select exists(
    select 1 from public.leases
    where owner_user_id = p_user_id and lease_status = 'active'
  ) into v_has_active_leases;

  if v_has_active_leases then
    raise exception 'Cannot delete account with active leases. Please end all leases first.';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  update public.activity set description = '[deleted user activity]' where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.notifications_archive where user_id = p_user_id;
  delete from public.user_preferences where user_id = p_user_id;
  delete from public.notification_settings where user_id = p_user_id;

  -- Phase 66 (D-12). Applications belong to a departing owner; see header (c).
  -- Applications first: link_id is ON DELETE SET NULL against
  -- rental_application_links, so the reverse order would set-null rows that are
  -- being deleted in the same statement block.
  delete from public.rental_applications where owner_user_id = p_user_id;
  delete from public.rental_application_links where owner_user_id = p_user_id;

  -- 2026-11-25: funnel events stay as anonymous counts, unlinked.
  update public.analytics_events set user_id = null where user_id = p_user_id;

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      status = 'inactive'
  where id = p_user_id;
end;
$function$;
