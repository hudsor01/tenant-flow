-- Phase 69 (COMPLY-01): key dates on a property - when the insurance ends, a
-- license or registration renews, property tax is due, an inspection is due.
--
-- One row is one obligation. due_date is its next date. A repeating row
-- (repeat_months set) stays open: complete_property_key_date moves due_date to
-- its next occurrence. A one-off row is closed by completed_on instead.
--
-- anchor_day is the day of the month the owner chose, so a date on the 31st
-- comes back to the 31st after a short month. The trigger keeps it; owners have
-- no grant on it, on completed_on or on last_completed_on.
--
-- document_id links a file already in the property's documents (the policy, the
-- license). Deleting the file clears the link.
--
-- Reminders are a separate migration. anonymize_deleted_user gains one delete;
-- its body is otherwise production's (md5(prosrc)
-- 53135a13a133797589157a0f1df0a125), kept verbatim in the rollback.

create table public.property_key_dates (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.users(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  kind text not null check (kind in ('insurance', 'license', 'property_tax', 'inspection', 'other')),
  label text check (char_length(btrim(label)) >= 1 and char_length(label) <= 100),
  due_date date not null check (due_date between date '2000-01-01' and date '2100-12-31'),
  repeat_months smallint check (repeat_months in (1, 3, 6, 12, 24, 36)),
  anchor_day smallint not null check (anchor_day between 1 and 31),
  notes text check (char_length(btrim(notes)) >= 1 and char_length(notes) <= 1000),
  document_id uuid references public.documents(id) on delete set null,
  completed_on date,
  last_completed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_key_dates_other_has_label_check
    check (kind <> 'other' or label is not null),
  constraint property_key_dates_completed_is_one_off_check
    check (completed_on is null or repeat_months is null)
);

create index property_key_dates_property_due_idx
  on public.property_key_dates (property_id, due_date);
create index property_key_dates_owner_due_idx
  on public.property_key_dates (owner_user_id, due_date)
  where completed_on is null;
create index property_key_dates_document_id_idx
  on public.property_key_dates (document_id)
  where document_id is not null;

comment on table public.property_key_dates is
  'Dates an owner tracks on a property (insurance, license, property tax, inspection, other). due_date is the next one; complete_property_key_date moves a repeating row on and closes a one-off.';
comment on column public.property_key_dates.anchor_day is
  'The day of the month the owner chose. Kept by set_property_key_date_anchor, so the 31st survives a short month.';

create function public.set_property_key_date_anchor()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_day integer := extract(day from new.due_date);
  v_month_end integer := extract(
    day from (date_trunc('month', new.due_date::timestamp) + interval '1 month - 1 day')
  );
begin
  -- A date that is where the kept day falls in its month keeps that day.
  if tg_op = 'INSERT' or v_day <> least(old.anchor_day, v_month_end) then
    new.anchor_day := v_day;
  end if;
  -- A finished one-off given a new date or a repeat is open again.
  if tg_op = 'UPDATE'
     and (new.due_date, new.repeat_months) is distinct from (old.due_date, old.repeat_months) then
    new.completed_on := null;
  end if;
  return new;
end;
$function$;

revoke all on function public.set_property_key_date_anchor() from public, anon, authenticated;

create trigger set_property_key_date_anchor
  before insert or update of due_date, repeat_months on public.property_key_dates
  for each row execute function public.set_property_key_date_anchor();

create trigger set_updated_at
  before update on public.property_key_dates
  for each row execute function public.set_updated_at();

alter table public.property_key_dates enable row level security;

revoke all on table public.property_key_dates from anon, authenticated;
grant select, delete on table public.property_key_dates to authenticated;
grant insert (owner_user_id, property_id, kind, label, due_date, repeat_months, notes, document_id)
  on table public.property_key_dates to authenticated;
grant update (kind, label, due_date, repeat_months, notes, document_id)
  on table public.property_key_dates to authenticated;

create policy property_key_dates_select_own
  on public.property_key_dates
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

create policy property_key_dates_insert_own
  on public.property_key_dates
  for insert
  to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and exists (
      select 1
      from public.properties p
      where p.id = property_key_dates.property_id
        and p.owner_user_id = (select auth.uid())
        and p.status <> 'inactive'
    )
    and (
      property_key_dates.document_id is null
      or exists (
        select 1
        from public.documents d
        where d.id = property_key_dates.document_id
          and d.entity_type = 'property'
          and d.entity_id = property_key_dates.property_id
      )
    )
  );

create policy property_key_dates_insert_requires_active_plan
  on public.property_key_dates
  as restrictive
  for insert
  to authenticated
  with check ((select public.assert_owner_can_write()));

create policy property_key_dates_update_own
  on public.property_key_dates
  for update
  to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (
    owner_user_id = (select auth.uid())
    and (
      property_key_dates.document_id is null
      or exists (
        select 1
        from public.documents d
        where d.id = property_key_dates.document_id
          and d.entity_type = 'property'
          and d.entity_id = property_key_dates.property_id
      )
    )
  );

create policy property_key_dates_delete_own
  on public.property_key_dates
  for delete
  to authenticated
  using (owner_user_id = (select auth.uid()));

-- Marks one date done. p_due_date is the date the owner was looking at: a
-- second click, or a page left open, finds it moved and changes nothing.
-- Returns the next due date, or null for a one-off.
create function public.complete_property_key_date(p_id uuid, p_due_date date, p_today date)
returns date
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_row public.property_key_dates;
  v_month date;
  v_next date;
begin
  select * into v_row
  from public.property_key_dates k
  where k.id = p_id
    and k.owner_user_id = (select auth.uid())
    and k.due_date = p_due_date
    and k.completed_on is null
  for update;

  if not found then
    raise exception 'key date not found or already done' using errcode = 'P0002';
  end if;

  if v_row.repeat_months is null then
    update public.property_key_dates
    set completed_on = v_today, last_completed_on = v_today
    where id = v_row.id;
    return null;
  end if;

  -- The first occurrence after this one that has not already passed, each on
  -- the kept day or the month's last day when the month is shorter.
  v_month := date_trunc('month', v_row.due_date::timestamp)::date;
  loop
    v_month := (v_month + make_interval(months => v_row.repeat_months))::date;
    v_next := v_month + (
      least(
        v_row.anchor_day,
        extract(day from (v_month + interval '1 month - 1 day'))::integer
      ) - 1
    );
    exit when v_next >= v_today;
  end loop;

  update public.property_key_dates
  set due_date = v_next, last_completed_on = v_today
  where id = v_row.id;
  return v_next;
end;
$function$;

revoke all on function public.complete_property_key_date(uuid, date, date) from public, anon, authenticated;
grant execute on function public.complete_property_key_date(uuid, date, date) to authenticated;

CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  delete from public.signup_attribution where user_id = p_user_id;
  delete from public.owner_feedback where owner_user_id = p_user_id;
  -- 2026-12-26: imported bank files, their rows with them.
  delete from public.bank_accounts where owner_user_id = p_user_id;
  -- 2026-12-26: private notes about tenants, and the emails sent to them.
  delete from public.tenant_communications where owner_user_id = p_user_id;
  -- 2026-12-27: property key dates, with the owner's notes on them.
  delete from public.property_key_dates where owner_user_id = p_user_id;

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
