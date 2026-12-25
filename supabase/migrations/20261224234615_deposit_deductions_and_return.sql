-- =============================================================================
-- Security deposit deductions and return (phase 66.6 plan 02, DEP-02)
-- =============================================================================
-- deposit_entries gains two kinds, 'deduction' and 'returned', stored negative,
-- so the amount held is still sum(amount) and a reversal still negates.
--
-- - Nothing takes the amount held below zero. Every writer that lowers it
--   checks under the lease row's lock (deposit_lock_lease).
-- - A deduction for unpaid rent also pays the charge: it posts a rent receipt
--   in the same transaction, so rent already counted when charged is not
--   counted again as money kept (66.6-CONTEXT D-07). The pair stays together:
--   reversing the deduction reverses the receipt, and reversing the receipt or
--   its charge on the rent ledger reverses the deduction, through one trigger.
-- - A deduction can point to a room of the lease's move-out inspection and to
--   an expense on the property. Deleting either clears the link and keeps the
--   entry: the only change append-only allows.
-- - deposit_settlements holds the day the tenant moved out of this lease,
--   which a state's return deadline counts from (D-10).
-- =============================================================================

alter table public.deposit_entries
  drop constraint deposit_entries_kind_check,
  drop constraint deposit_entries_sign_check,
  add column reason text,
  add column description text
    constraint deposit_entries_description_check
    check (char_length(description) between 1 and 500),
  add column inspection_room_id uuid references public.inspection_rooms(id) on delete set null,
  add column expense_id uuid references public.expenses(id) on delete set null,
  add column rent_receipt_id uuid references public.rent_receipts(id) on delete set null,
  add constraint deposit_entries_kind_check
    check (kind in ('received', 'deduction', 'returned')),
  add constraint deposit_entries_sign_check check (
    amount <> 0 and (amount > 0) = ((kind = 'received') = (reverses_id is null))
  ),
  add constraint deposit_entries_reason_check check (
    (kind = 'deduction' and reason is not null
      and reason in ('unpaid_rent', 'cleaning', 'damage', 'other'))
    or (kind <> 'deduction' and reason is null)
  ),
  add constraint deposit_entries_links_check check (
    kind = 'deduction'
    or (inspection_room_id is null and expense_id is null and rent_receipt_id is null)
  );

comment on table public.deposit_entries is
  'Append-only record of each security deposit received, deducted and returned per lease, in dollars, apart from the rent ledger. Received is positive, deductions and returns negative, so the amount held is sum(amount). Written only by the deposit RPCs; a correction is a reversal row (reverses_id).';
comment on column public.deposit_entries.rent_receipt_id is
  'The rent receipt an unpaid_rent deduction posted. Reversing either one reverses the other.';

create index idx_deposit_entries_inspection_room
  on public.deposit_entries (inspection_room_id) where inspection_room_id is not null;
create index idx_deposit_entries_expense
  on public.deposit_entries (expense_id) where expense_id is not null;
create unique index uq_deposit_entries_rent_receipt
  on public.deposit_entries (rent_receipt_id) where rent_receipt_id is not null;

create table public.deposit_settlements (
  lease_id      uuid primary key references public.leases(id) on delete cascade,
  owner_user_id uuid not null references public.users(id) on delete cascade,
  moved_out_on  date not null
                constraint deposit_settlements_moved_out_on_check check (isfinite(moved_out_on)),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.deposit_settlements is
  'The day the tenant moved out of a lease, which a deposit''s return deadline counts from. Written only by set_deposit_moved_out and record_deposit_returned.';
create index idx_deposit_settlements_owner on public.deposit_settlements (owner_user_id);
create trigger set_updated_at before update on public.deposit_settlements
  for each row execute function public.set_updated_at();

alter table public.deposit_settlements enable row level security;
create policy deposit_settlements_select_owner on public.deposit_settlements
  for select to authenticated
  using (owner_user_id = (select auth.uid()));
revoke all on table public.deposit_settlements from public, anon, authenticated;
grant select on table public.deposit_settlements to authenticated;

create or replace function public.deposit_entries_append_only()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_links constant text[] := array['inspection_room_id', 'expense_id', 'rent_receipt_id'];
begin
  if pg_trigger_depth() > 1 then
    -- A lease or account being removed takes its entries with it.
    if tg_op = 'DELETE' then
      return old;
    end if;
    -- A deleted inspection room or expense clears its link, nothing else.
    if to_jsonb(new) - v_links = to_jsonb(old) - v_links
       and (new.inspection_room_id is null or new.inspection_room_id = old.inspection_room_id)
       and (new.expense_id is null or new.expense_id = old.expense_id)
       and (new.rent_receipt_id is null or new.rent_receipt_id = old.rent_receipt_id) then
      return new;
    end if;
  end if;
  raise exception 'Deposit entries are append-only; reverse the entry instead.'
    using errcode = '0A000';
end;
$function$;

-- Checks the caller may add to this lease's deposit, locks the lease row, and
-- answers the amount held.
create function public.deposit_lock_lease(p_lease_id uuid)
returns numeric
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_status text;
begin
  perform public.assert_owner_can_write();
  select l.lease_status into v_status
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = (select auth.uid())
     for update;
  if not found or v_status = 'inactive' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return (
    select coalesce(sum(e.amount), 0) from public.deposit_entries e
     where e.lease_id = p_lease_id
  );
end;
$function$;

-- The amount to the cent, refused unless it is above zero and no more than
-- what is held; and the day, refused unless it is a real one, not to come.
create function public.deposit_checked_outflow(p_amount numeric, p_held numeric, p_day date)
returns numeric
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_amount numeric := round(p_amount, 2);
begin
  if (v_amount > 0) is not true then
    raise exception 'Enter an amount greater than $0.' using errcode = '22023';
  end if;
  if (v_amount <= p_held) is not true then
    raise exception 'That is more than the deposit you hold for this lease.'
      using errcode = '22023';
  end if;
  if (p_day between date '1900-01-01' and current_date + 1) is not true then
    raise exception 'Choose today or an earlier date.' using errcode = '22023';
  end if;
  return v_amount;
end;
$function$;

create function public.record_deposit_deduction(
  p_lease_id uuid,
  p_amount numeric,
  p_deducted_on date,
  p_reason text,
  p_description text,
  p_charge_id uuid default null,
  p_inspection_room_id uuid default null,
  p_expense_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_owner uuid := (select auth.uid());
  v_held numeric := public.deposit_lock_lease(p_lease_id);
  v_amount numeric := public.deposit_checked_outflow(p_amount, v_held, p_deducted_on);
  v_owed numeric;
  v_receipt uuid;
  v_id uuid;
begin
  if (p_reason in ('unpaid_rent', 'cleaning', 'damage', 'other')) is not true then
    raise exception 'Choose a reason for the deduction.' using errcode = '22023';
  end if;
  if nullif(btrim(p_description), '') is null then
    raise exception 'Describe the deduction.' using errcode = '22023';
  end if;
  if (p_reason = 'unpaid_rent') <> (p_charge_id is not null) then
    raise exception 'Choose the unpaid charge this deduction pays.' using errcode = '22023';
  end if;

  if p_inspection_room_id is not null and not exists (
    select 1 from public.inspection_rooms r
      join public.inspections i on i.id = r.inspection_id
     where r.id = p_inspection_room_id
       and i.lease_id = p_lease_id
       and i.owner_user_id = v_owner
       and i.inspection_type = 'move_out'
  ) then
    raise exception 'Choose a room from this lease''s move-out inspection.'
      using errcode = '22023';
  end if;

  if p_expense_id is not null and not exists (
    select 1 from public.expenses x
      join public.leases l on l.id = p_lease_id
      join public.units u on u.id = l.unit_id
     where x.id = p_expense_id
       and x.owner_user_id = v_owner
       and x.property_id = u.property_id
       and x.status = 'active'
  ) then
    raise exception 'Choose an expense on this lease''s property.' using errcode = '22023';
  end if;

  if p_charge_id is not null then
    select c.amount - coalesce((
        select sum(r.amount) from public.rent_receipts r where r.charge_id = c.id
      ), 0)
      into v_owed
      from public.rent_charges c
     where c.id = p_charge_id
       and c.lease_id = p_lease_id
       and c.owner_user_id = v_owner
       and c.reverses_id is null
       and not exists (select 1 from public.rent_charges v where v.reverses_id = c.id)
       for update of c;
    if v_owed is null then
      raise exception 'Choose the unpaid charge this deduction pays.' using errcode = '22023';
    end if;
    if v_amount > v_owed then
      raise exception 'That is more than is still owed on this charge.' using errcode = '22023';
    end if;

    insert into public.rent_receipts (
      charge_id, lease_id, owner_user_id, amount, method, received_date, description
    )
    values (
      p_charge_id, p_lease_id, v_owner, v_amount, 'Security deposit', p_deducted_on,
      'Paid from the security deposit'
    )
    returning id into v_receipt;
  end if;

  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, reason, description,
    inspection_room_id, expense_id, rent_receipt_id
  )
  values (
    p_lease_id, v_owner, 'deduction', -v_amount, p_deducted_on, p_reason,
    btrim(p_description), p_inspection_room_id, p_expense_id, v_receipt
  )
  returning id into v_id;
  return v_id;
end;
$function$;

comment on function public.record_deposit_deduction(uuid, numeric, date, text, text, uuid, uuid, uuid) is
  'Records money kept from the deposit the caller holds on their own lease. An unpaid_rent deduction names a charge and also posts its receipt. Refused above the amount held or, for a charge, above what is owed on it.';

create function public.set_deposit_moved_out(p_lease_id uuid, p_moved_out_on date)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public.deposit_lock_lease(p_lease_id);
  if (p_moved_out_on between date '1900-01-01' and current_date + 1) is not true then
    raise exception 'Choose today or an earlier date.' using errcode = '22023';
  end if;
  insert into public.deposit_settlements (lease_id, owner_user_id, moved_out_on)
  values (p_lease_id, (select auth.uid()), p_moved_out_on)
  on conflict (lease_id) do update set moved_out_on = excluded.moved_out_on;
end;
$function$;

comment on function public.set_deposit_moved_out(uuid, date) is
  'Saves the day the tenant moved out of the caller''s own lease; a second call changes it.';

create function public.record_deposit_returned(
  p_lease_id uuid,
  p_amount numeric,
  p_returned_on date,
  p_moved_out_on date,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_held numeric := public.deposit_lock_lease(p_lease_id);
  v_amount numeric := public.deposit_checked_outflow(p_amount, v_held, p_returned_on);
  v_id uuid;
begin
  perform public.set_deposit_moved_out(p_lease_id, p_moved_out_on);
  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, description
  )
  values (
    p_lease_id, (select auth.uid()), 'returned', -v_amount, p_returned_on,
    nullif(btrim(p_description), '')
  )
  returning id into v_id;
  return v_id;
end;
$function$;

comment on function public.record_deposit_returned(uuid, numeric, date, date, text) is
  'Records money the caller gave back from the deposit on their own lease, with the day the tenant moved out. Refused above the amount held.';

create or replace function public.reverse_deposit_entry(
  p_entry_id uuid,
  p_today date default current_date
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_owner uuid := (select auth.uid());
  v_entry public.deposit_entries;
begin
  select * into v_entry
    from public.deposit_entries
   where id = p_entry_id and owner_user_id = v_owner;
  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  -- Two writes to one deposit run one after the other.
  perform 1 from public.leases where id = v_entry.lease_id for update;

  if v_entry.reverses_id is not null
     or exists (select 1 from public.deposit_entries where reverses_id = p_entry_id) then
    return;
  end if;

  -- The receipt's reversal reverses this entry (reverse_deposit_with_receipt).
  if v_entry.rent_receipt_id is not null then
    perform public.reverse_receipt(v_entry.rent_receipt_id, p_today);
    return;
  end if;

  if v_entry.amount > (
    select sum(e.amount) from public.deposit_entries e where e.lease_id = v_entry.lease_id
  ) then
    raise exception 'Part of this deposit has been deducted or returned. Reverse those entries first.'
      using errcode = '22023';
  end if;

  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, held_where, reason,
    description, reverses_id
  )
  values (
    v_entry.lease_id, v_owner, v_entry.kind, -v_entry.amount,
    public.owner_local_day(p_today), v_entry.held_where, v_entry.reason,
    v_entry.description, p_entry_id
  );
end;
$function$;

create function public.reverse_deposit_with_receipt()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, reason, description, reverses_id
  )
  select e.lease_id, e.owner_user_id, e.kind, -e.amount, new.received_date,
         e.reason, e.description, e.id
    from public.deposit_entries e
   where e.rent_receipt_id = new.reverses_id
     and e.owner_user_id = new.owner_user_id
  on conflict (reverses_id) where reverses_id is not null do nothing;
  return null;
end;
$function$;

comment on function public.reverse_deposit_with_receipt() is
  'When a receipt posted by an unpaid_rent deposit deduction is reversed, by any route, reverses the deduction too.';

create trigger trg_rent_receipts_reverse_deposit
  after insert on public.rent_receipts
  for each row when (new.reverses_id is not null)
  execute function public.reverse_deposit_with_receipt();

revoke all on function public.deposit_lock_lease(uuid) from public, anon, authenticated;
revoke all on function public.deposit_checked_outflow(numeric, numeric, date) from public, anon, authenticated;
revoke all on function public.reverse_deposit_with_receipt() from public, anon, authenticated;
revoke all on function public.record_deposit_deduction(uuid, numeric, date, text, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_deposit_moved_out(uuid, date) from public, anon, authenticated;
revoke all on function public.record_deposit_returned(uuid, numeric, date, date, text) from public, anon, authenticated;
grant execute on function public.record_deposit_deduction(uuid, numeric, date, text, text, uuid, uuid, uuid) to authenticated;
grant execute on function public.set_deposit_moved_out(uuid, date) to authenticated;
grant execute on function public.record_deposit_returned(uuid, numeric, date, date, text) to authenticated;
