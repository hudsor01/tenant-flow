-- An expense belongs to a property, not only to a maintenance request
-- (phase 66.4, EXP-01, EXP-02, EXP-05; D-01..D-07, D-15, D-17, C-5).
--
-- Before: public.expenses held only repair costs. maintenance_request_id was
-- NOT NULL, the row had no owner, property, unit or category column, and all
-- four owner policies reached the owner through a join on
-- maintenance_requests. A mortgage payment, an insurance premium or a tax bill
-- could not be recorded, and "category" in the reports was vendor_name.
--
-- After:
--   1. expenses gains owner_user_id (users, cascade), property_id
--      (properties, cascade), unit_id (units, set null; optional), category
--      (one of 15 slugs) and recurrence_id (its FK to expense_recurrences is
--      added by _expense_recurrences.sql, which follows this file).
--      maintenance_request_id becomes nullable and keeps its ON DELETE CASCADE,
--      so deleting a request still deletes its repair costs (D-02).
--   2. Existing rows are backfilled from their request (owner, the request's
--      unit and that unit's property) with category repairs (D-05, D-17),
--      behind a guard that aborts before any row changes if one expense
--      cannot be attributed to a property of its request's owner.
--   3. amount must be positive (refunds and credits are out of scope) and
--      category must be one of the 15 slugs (D-06, D-15).
--   4. The BEFORE INSERT OR UPDATE trigger trg_expenses_derive_and_check fills
--      owner, property, unit and category from a maintenance request, and
--      refuses an expense whose owner, property or unit disagrees with its
--      request, whose property belongs to another account, or whose unit is
--      not on its property (D-04). It compares with NEW.owner_user_id, never
--      the caller, so the recurrence cron, the RPCs and the replay work too.
--   5. Moving a maintenance request to another unit moves its expenses to that
--      unit and its property (trg_maintenance_unit_to_expenses, C-5).
--   6. set_updated_at() keeps updated_at current (D-06).
--   7. The four owner policies key on owner_user_id = (select auth.uid())
--      (D-07). The RESTRICTIVE expenses_insert_requires_active_plan policy is
--      not touched, so a lapsed owner still cannot add an expense.
--
-- Prod check before writing (2026-12-03): expenses holds 1 row (412.37,
-- maintenance-linked, active); 0 rows lack a request -> unit -> property
-- chain or sit on a property of another owner, so the guard passes and the
-- amount CHECK validates. maintenance_requests.unit_id is uuid NOT NULL and
-- the request has no property_id column (its property is units.property_id).
-- expenses has no triggers. 10 legacy synthetic requests have an owner that
-- differs from their unit's owner; they have 0 expenses, and the trigger
-- refuses any future expense on them (the derived property is not the
-- request owner's).
--
-- The old client keeps working between this apply and the Vercel deploy
-- (D-04, RESEARCH Pitfall 2): its insert sends maintenance_request_id,
-- amount, expense_date and vendor_name only. BEFORE row triggers run before
-- NOT NULL checks and before the policy's WITH CHECK, so the trigger fills
-- owner_user_id, property_id, unit_id and category first, and WITH CHECK then
-- holds owner_user_id to the caller. Its list embed of
-- maintenance_requests(units(properties(name))) is unchanged.
--
-- Grants: the table keeps its authenticated table grants; RLS is the
-- barrier (D-08). Both trigger functions are SECURITY DEFINER with
-- search_path pinned, revoked from public, anon and authenticated, and
-- granted to no one: Postgres checks EXECUTE on a trigger function only when
-- the trigger is created, not when it fires, so no role needs it, and nobody
-- can call either over RPC.
--
-- Applied only through the owner-gated MCP apply_migration (plan 13), after
-- the owner has read this file; then renamed to production's version. This
-- file stays pure ASCII.

-- -----------------------------------------------------------------------------
-- 1. New columns, nullable until the backfill has filled them
-- -----------------------------------------------------------------------------
alter table public.expenses
  add column owner_user_id uuid,
  add column property_id uuid,
  add column unit_id uuid,
  add column category text,
  add column recurrence_id uuid;

-- -----------------------------------------------------------------------------
-- 2. Guard: stop before any row changes (D-05)
-- -----------------------------------------------------------------------------
-- An expense with no request -> unit -> property chain, or whose property
-- belongs to someone other than the request's owner, cannot be attributed.
-- The migration aborts (and rolls back) rather than guessing an owner.
do $$
declare
  v_bad bigint;
begin
  select count(*)
    into v_bad
    from public.expenses e
    left join public.maintenance_requests mr on mr.id = e.maintenance_request_id
    left join public.units u on u.id = mr.unit_id
    left join public.properties p on p.id = u.property_id
   where p.id is null
      or p.owner_user_id is distinct from mr.owner_user_id;

  if v_bad > 0 then
    raise exception 'backfill aborted: % expenses cannot be attributed', v_bad;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Backfill from each row's maintenance request (D-05, D-17)
-- -----------------------------------------------------------------------------
-- Runs before trg_expenses_derive_and_check exists, so it is a plain update.
-- Every existing expense is a repair cost, so its category is repairs.
update public.expenses e
   set owner_user_id = mr.owner_user_id,
       property_id = u.property_id,
       unit_id = mr.unit_id,
       category = 'repairs'
  from public.maintenance_requests mr
  join public.units u on u.id = mr.unit_id
 where mr.id = e.maintenance_request_id;

-- -----------------------------------------------------------------------------
-- 4. Column alterations
-- -----------------------------------------------------------------------------
-- owner_user_id: every expense has an owner; the policies key on it (D-07).
alter table public.expenses alter column owner_user_id set not null;
-- property_id: every expense belongs to a property (D-02).
alter table public.expenses alter column property_id set not null;
-- category: every expense has a category; the trigger supplies repairs for a
-- maintenance-linked insert that sends none.
alter table public.expenses alter column category set not null;
-- maintenance_request_id: DROPS NOT NULL so a property cost needs no request.
-- expenses_maintenance_request_id_fkey (on delete cascade) is unchanged, so
-- deleting a request still deletes its repair costs (D-02).
alter table public.expenses alter column maintenance_request_id drop not null;

-- -----------------------------------------------------------------------------
-- 5. Foreign keys and CHECKs (names are contracts for other plans' tests)
-- -----------------------------------------------------------------------------
-- Deleting an owner or a property deletes its expenses. Hard-deleting a unit
-- keeps a whole-property expense recorded against it with unit_id null; a
-- maintenance-linked expense on that unit goes with its request through the
-- request's own cascade.
alter table public.expenses
  add constraint expenses_owner_user_id_fkey
    foreign key (owner_user_id) references public.users(id) on delete cascade,
  add constraint expenses_property_id_fkey
    foreign key (property_id) references public.properties(id) on delete cascade,
  add constraint expenses_unit_id_fkey
    foreign key (unit_id) references public.units(id) on delete set null;

-- One slug per Schedule E line plus hoa, in D-15 order. The list lives in
-- supabase/functions/_shared/expense-categories.ts;
-- src/lib/__tests__/expense-categories-parity.test.ts fails if they drift.
alter table public.expenses
  add constraint expenses_category_check check (category in (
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
  ));

-- Refunds and credits (negative amounts) are out of scope (D-06).
alter table public.expenses
  add constraint expenses_amount_positive_check check (amount > 0);

-- -----------------------------------------------------------------------------
-- 6. Indexes
-- -----------------------------------------------------------------------------
-- The readers filter by owner or property and a date range (D-06). They also
-- cover the owner and property foreign keys. The unit index serves the units
-- FK's set null on a unit delete. The recurrence index arrives with
-- _expense_recurrences.sql as its unique (recurrence_id, expense_date) index.
create index idx_expenses_owner_date on public.expenses (owner_user_id, expense_date);
create index idx_expenses_property_date on public.expenses (property_id, expense_date);
create index idx_expenses_unit_id on public.expenses (unit_id);

-- -----------------------------------------------------------------------------
-- 7. Derive and check every write (D-04)
-- -----------------------------------------------------------------------------
-- a. A maintenance-linked INSERT, or an UPDATE that changes the request:
--    load the request's owner, unit and the unit's property (23503 if the
--    request does not exist). Any supplied non-null owner_user_id,
--    property_id or unit_id must equal the request's (42501); then all three
--    are set from the request and a missing category becomes repairs.
-- b. An UPDATE of a maintenance-linked row that keeps its request: the owner
--    and property must still equal the request's, and a non-null unit_id the
--    request's unit (42501). A NULL unit_id is accepted, and so is a request
--    or a unit that is no longer there: hard-deleting a unit fires both the
--    units FK's set null on this row and the cascade that deletes its
--    request, in either order, and neither may raise; the request's cascade
--    then deletes the row. The FK still refuses a request that never existed.
-- c. An UPDATE that keeps property_id when that property no longer exists
--    returns the row unchecked, so no write made during a property hard
--    delete can fail the delete with 42501. Today no write reaches it:
--    Postgres queues a cascade's own actions (the units FK's or the rule
--    FK's set null) behind every first-level action of the delete, so
--    expenses_property_id_fkey's cascade has already deleted the row (the
--    replay's property-hard-delete case). The return keeps that so if a
--    later trigger writes an expense during the delete. Outside a delete the
--    FK guarantees the property exists, and an INSERT or an UPDATE that
--    changes property_id always gets the full check.
-- d. Every other write: the property must be owned by the row's owner (42501)
--    and a unit must be on the row's property (23514). A NULL owner or
--    property is left to the NOT NULL constraints, which run after this
--    trigger.
-- SECURITY DEFINER so the request, unit and property of another owner can be
-- read (and the mismatch refused) under RLS; it compares with
-- NEW.owner_user_id, and the policies' WITH CHECK then holds that to the
-- caller.
create function public.expenses_derive_and_check()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_mr_found    boolean;
  v_mr_owner    uuid;
  v_mr_unit     uuid;
  v_mr_property uuid;
  v_derive      boolean;
begin
  if new.maintenance_request_id is not null then
    select mr.owner_user_id, mr.unit_id, u.property_id
      into v_mr_owner, v_mr_unit, v_mr_property
      from public.maintenance_requests mr
      left join public.units u on u.id = mr.unit_id
     where mr.id = new.maintenance_request_id;
    v_mr_found := found;

    -- OLD is read only on UPDATE.
    if tg_op = 'INSERT' then
      v_derive := true;
    else
      v_derive := new.maintenance_request_id is distinct from old.maintenance_request_id;
    end if;

    if v_derive then
      if not v_mr_found or v_mr_property is null then
        raise exception 'Maintenance request not found'
          using errcode = '23503',
            detail = 'maintenance_request_id must reference a request whose unit exists.';
      end if;

      if (new.owner_user_id is not null and new.owner_user_id <> v_mr_owner)
         or (new.property_id is not null and new.property_id <> v_mr_property)
         or (new.unit_id is not null and new.unit_id <> v_mr_unit) then
        raise exception 'The expense must match its maintenance request'
          using errcode = '42501',
            detail = 'owner_user_id, property_id and unit_id must be the maintenance request''s owner, its unit''s property and its unit.';
      end if;

      new.owner_user_id := v_mr_owner;
      new.property_id := v_mr_property;
      new.unit_id := v_mr_unit;
      new.category := coalesce(new.category, 'repairs');
    elsif v_mr_found then
      if new.owner_user_id is distinct from v_mr_owner
         or (v_mr_property is not null and new.property_id is distinct from v_mr_property)
         or (new.unit_id is not null and new.unit_id is distinct from v_mr_unit) then
        raise exception 'The expense must match its maintenance request'
          using errcode = '42501',
            detail = 'owner_user_id, property_id and unit_id must be the maintenance request''s owner, its unit''s property and its unit.';
      end if;
    end if;
  end if;

  if new.owner_user_id is null or new.property_id is null then
    return new;
  end if;

  -- OLD is read only on UPDATE.
  if tg_op = 'UPDATE' then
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
    raise exception 'Cannot record an expense on a property owned by a different account'
      using errcode = '42501',
        detail = 'property_id must reference a property owned by the expense owner (owner_user_id).';
  end if;

  if new.unit_id is not null and not exists (
    select 1
      from public.units u
     where u.id = new.unit_id
       and u.property_id = new.property_id
  ) then
    raise exception 'The unit is not on this property'
      using errcode = '23514',
        detail = 'unit_id must reference a unit of the expense''s property (property_id).';
  end if;

  return new;
end;
$function$;

revoke all on function public.expenses_derive_and_check() from public, anon, authenticated;

comment on function public.expenses_derive_and_check() is
  'BEFORE INSERT OR UPDATE on expenses: fills owner, property, unit and category (repairs) from a maintenance request and refuses an expense that disagrees with its request, sits on another account''s property, or names a unit that is not on its property. Trigger-only; no role may execute it.';

-- Created after the backfill, so the backfill never ran through it.
create trigger trg_expenses_derive_and_check
  before insert or update on public.expenses
  for each row
  execute function public.expenses_derive_and_check();

-- -----------------------------------------------------------------------------
-- 8. A moved request moves its costs (C-5)
-- -----------------------------------------------------------------------------
-- Readers used to reach an expense's unit and property through the request's
-- CURRENT unit, so moving a request moved its costs. Now that the expense
-- stores both, this trigger keeps that behaviour: it copies the request's new
-- unit, and that unit's property, to every expense of the request. The update
-- runs through trg_expenses_derive_and_check, so moving a request onto
-- another account's property is refused there (42501) when it has costs.
-- AFTER UPDATE with a WHEN clause, as trg_log_maintenance_status_activity:
-- WHEN compares the rows as written, after every BEFORE trigger.
-- SECURITY DEFINER so the owner's request update can write the expense rows
-- whatever RLS would allow the caller.
create function public.propagate_maintenance_unit_to_expenses()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  update public.expenses e
     set unit_id = new.unit_id,
         property_id = (select u.property_id from public.units u where u.id = new.unit_id)
   where e.maintenance_request_id = new.id;
  return new;
end;
$function$;

revoke all on function public.propagate_maintenance_unit_to_expenses() from public, anon, authenticated;

comment on function public.propagate_maintenance_unit_to_expenses() is
  'AFTER UPDATE on maintenance_requests when the unit changes: moves the request''s expenses to the new unit and its property. Trigger-only; no role may execute it.';

create trigger trg_maintenance_unit_to_expenses
  after update on public.maintenance_requests
  for each row
  when (old.unit_id is distinct from new.unit_id)
  execute function public.propagate_maintenance_unit_to_expenses();

-- -----------------------------------------------------------------------------
-- 9. updated_at (D-06)
-- -----------------------------------------------------------------------------
-- expenses had no updated_at trigger; set_updated_at() is the one in use.
create trigger set_expenses_updated_at
  before update on public.expenses
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 10. Policies on the owner column (D-07)
-- -----------------------------------------------------------------------------
-- Each owner policy joined through maintenance_requests, which a property
-- expense (no request) cannot satisfy. Each is dropped and re-created under
-- its own name on owner_user_id, one policy per operation, to authenticated
-- only (anon has no expense access). The RESTRICTIVE active-plan INSERT
-- policy stays as it is and still applies to every insert.
-- IF EXISTS because the ledger and production differ here: production has
-- all four (verified 2026-12-03, .planning/phases/66.4-record-any-expense/
-- prod-baseline/policies.sql), but on a replay from empty
-- 20260306140000_documents_owner_column.sql drops
-- get_current_property_owner_id() with CASCADE, which drops the four base
-- schema policies that called it, so none exists by this file.

-- SELECT: an owner reads only their own expenses.
drop policy if exists expenses_select_owner on public.expenses;
create policy expenses_select_owner on public.expenses for select to authenticated
  using (owner_user_id = (select auth.uid()));
comment on policy expenses_select_owner on public.expenses is
  'An owner reads only their own expenses (owner_user_id is the caller).';

-- INSERT: the new row must be the caller's. Checked after the BEFORE trigger,
-- so a request-linked insert is held to the request's owner.
drop policy if exists expenses_insert_owner on public.expenses;
create policy expenses_insert_owner on public.expenses for insert to authenticated
  with check (owner_user_id = (select auth.uid()));
comment on policy expenses_insert_owner on public.expenses is
  'An owner inserts only expenses whose owner_user_id is the caller; the BEFORE trigger derives it for a request-linked insert first.';

-- UPDATE: only the caller's rows, and they stay the caller's.
drop policy if exists expenses_update_owner on public.expenses;
create policy expenses_update_owner on public.expenses for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));
comment on policy expenses_update_owner on public.expenses is
  'An owner updates only their own expenses and cannot hand one to another account.';

-- DELETE: only the caller's rows.
drop policy if exists expenses_delete_owner on public.expenses;
create policy expenses_delete_owner on public.expenses for delete to authenticated
  using (owner_user_id = (select auth.uid()));
comment on policy expenses_delete_owner on public.expenses is
  'An owner deletes only their own expenses.';

-- -----------------------------------------------------------------------------
-- 11. Column comments
-- -----------------------------------------------------------------------------
comment on column public.expenses.owner_user_id is
  'The owner (users.id). Derived from the maintenance request when one is set; the policies key on it.';
comment on column public.expenses.property_id is
  'The property the cost belongs to. Derived from the request''s unit when a maintenance request is set.';
comment on column public.expenses.unit_id is
  'Optional unit of property_id; NULL is a whole-property cost. Follows the request''s unit when a maintenance request is set.';
comment on column public.expenses.category is
  'One of 15 slugs, one per Schedule E line plus hoa; the list lives in supabase/functions/_shared/expense-categories.ts.';
comment on column public.expenses.recurrence_id is
  'The recurring rule that generated this expense, or NULL for a one-off.';
comment on column public.expenses.maintenance_request_id is
  'Optional maintenance request; deleting the request deletes the expense.';
comment on column public.expenses.vendor_name is
  'The payee (shown as Payee), not a category.';
