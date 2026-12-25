-- Rollback of *_deposit_deductions_and_return.sql: back to deposits received
-- only. It fails on the first added constraint, changing nothing, while any
-- deduction or return is recorded: export those and the move-out days
-- (deposit_settlements) and decide what to do with them first.
begin;
drop trigger if exists trg_rent_receipts_reverse_deposit on public.rent_receipts;
drop function if exists public.reverse_deposit_with_receipt();
drop function if exists public.record_deposit_returned(uuid, numeric, date, date, text);
drop function if exists public.set_deposit_moved_out(uuid, date);
drop function if exists public.record_deposit_deduction(uuid, numeric, date, text, text, uuid, uuid, uuid);
drop function if exists public.deposit_checked_outflow(numeric, numeric, date);
drop function if exists public.deposit_lock_lease(uuid);
drop table if exists public.deposit_settlements;
alter table public.deposit_entries
  drop constraint deposit_entries_kind_check,
  drop constraint deposit_entries_sign_check,
  drop constraint deposit_entries_reason_check,
  drop constraint deposit_entries_links_check,
  add constraint deposit_entries_kind_check check (kind in ('received')),
  add constraint deposit_entries_sign_check check (
    (reverses_id is null and amount > 0) or (reverses_id is not null and amount < 0)
  );
alter table public.deposit_entries
  drop column reason,
  drop column description,
  drop column inspection_room_id,
  drop column expense_id,
  drop column rent_receipt_id;

create or replace function public.deposit_entries_append_only()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  -- A lease or account being removed takes its entries with it.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'Deposit entries are append-only; reverse the entry instead.'
    using errcode = '0A000';
end;
$function$;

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

  -- Two reversals of one entry run one after the other.
  perform 1 from public.leases where id = v_entry.lease_id for update;

  if v_entry.reverses_id is not null
     or exists (select 1 from public.deposit_entries where reverses_id = p_entry_id) then
    return;
  end if;

  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, held_where, reverses_id
  )
  values (
    v_entry.lease_id, v_owner, v_entry.kind, -v_entry.amount,
    public.owner_local_day(p_today), v_entry.held_where, p_entry_id
  );
end;
$function$;
commit;
