-- =============================================================================
-- Security deposits received (phase 66.6 plan 01, DEP-01)
-- =============================================================================
-- leases.security_deposit is the amount agreed. Nothing recorded what an owner
-- actually received. deposit_entries does, in its own table and never on the
-- rent ledger: every rent figure (collection rate, revenue, rent roll, late
-- alerts) reads rent_charges and rent_receipts, and a deposit is not rent
-- (66.6-CONTEXT D-01).
--
-- - Append-only. A mistake is corrected by a reversal row that negates the
--   entry it names; the original stays.
-- - Owners read their own rows and write none directly. The two functions
--   below are the only writers, so each takes the lease row's lock first and
--   plan 02 can hold "never below zero" in the same place.
-- - amount is numeric(10,2) DOLLARS, as on the rent ledger.
-- - kind allows only 'received' until plan 02 adds deductions and returns.
-- - A lapsed owner adds no entry but can still reverse one (D-15).
-- =============================================================================

create table public.deposit_entries (
  id            uuid primary key default gen_random_uuid(),
  lease_id      uuid not null references public.leases(id) on delete cascade,
  owner_user_id uuid not null references public.users(id) on delete cascade,
  kind          text not null
                constraint deposit_entries_kind_check check (kind in ('received')),
  amount        numeric(10,2) not null,
  entry_date    date not null
                constraint deposit_entries_entry_date_check check (isfinite(entry_date)),
  held_where    text
                constraint deposit_entries_held_where_check
                check (char_length(held_where) between 1 and 80),
  reverses_id   uuid references public.deposit_entries(id),
  created_at    timestamptz not null default now(),
  constraint deposit_entries_sign_check check (
    (reverses_id is null and amount > 0) or (reverses_id is not null and amount < 0)
  )
);

comment on table public.deposit_entries is
  'Append-only record of security deposits received per lease, in dollars, apart from the rent ledger. Written only by record_deposit_received and reverse_deposit_entry; a correction is a reversal row (reverses_id).';
comment on column public.deposit_entries.held_where is
  'The owner''s own label for where the deposit is kept (a bank or account name), never an account number.';

create index idx_deposit_entries_lease on public.deposit_entries (lease_id);
create index idx_deposit_entries_owner on public.deposit_entries (owner_user_id);
-- At most one reversal per entry.
create unique index uq_deposit_entries_reverses
  on public.deposit_entries (reverses_id) where reverses_id is not null;

alter table public.deposit_entries enable row level security;

create policy deposit_entries_select_owner on public.deposit_entries
  for select to authenticated
  using (owner_user_id = (select auth.uid()));
comment on policy deposit_entries_select_owner on public.deposit_entries is
  'An owner reads only their own deposit entries.';

revoke all on table public.deposit_entries from public, anon, authenticated;
grant select on table public.deposit_entries to authenticated;

create function public.deposit_entries_append_only()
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

revoke all on function public.deposit_entries_append_only() from public, anon, authenticated;

create trigger deposit_entries_no_mutate
  before update or delete on public.deposit_entries
  for each row execute function public.deposit_entries_append_only();

create function public.record_deposit_received(
  p_lease_id uuid,
  p_amount numeric,
  p_received_date date,
  p_held_where text default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_owner uuid := (select auth.uid());
  v_status text;
  v_id uuid;
begin
  perform public.assert_owner_can_write();

  select l.lease_status into v_status
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner
     for update;
  if not found or v_status = 'inactive' then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if (round(p_amount, 2) > 0 and round(p_amount, 2) <= 99999999.99) is not true then
    raise exception 'Enter an amount greater than $0.' using errcode = '22023';
  end if;

  -- One day ahead of UTC is the furthest any owner's own day can be.
  if (p_received_date between date '1900-01-01' and current_date + 1) is not true then
    raise exception 'Choose today or an earlier date.' using errcode = '22023';
  end if;

  insert into public.deposit_entries (
    lease_id, owner_user_id, kind, amount, entry_date, held_where
  )
  values (
    p_lease_id, v_owner, 'received', round(p_amount, 2), p_received_date,
    nullif(btrim(p_held_where), '')
  )
  returning id into v_id;
  return v_id;
end;
$function$;

comment on function public.record_deposit_received(uuid, numeric, date, text) is
  'Records a security deposit the caller received on their own lease. Dollars. Refused on a lapsed plan and on a deleted lease.';

create function public.reverse_deposit_entry(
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

comment on function public.reverse_deposit_entry(uuid, date) is
  'Posts the exact negation of one of the caller''s deposit entries, dated their own day. A second call, or a call on a reversal, changes nothing. Allowed on a lapsed plan: it corrects a record.';

revoke all on function public.record_deposit_received(uuid, numeric, date, text) from public, anon, authenticated;
revoke all on function public.reverse_deposit_entry(uuid, date) from public, anon, authenticated;
grant execute on function public.record_deposit_received(uuid, numeric, date, text) to authenticated;
grant execute on function public.reverse_deposit_entry(uuid, date) to authenticated;
