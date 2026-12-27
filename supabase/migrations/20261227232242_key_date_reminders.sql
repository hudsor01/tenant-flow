-- Phase 69 (COMPLY-02): reminders before a property's key date is due.
--
-- 1. public.property_key_date_reminders holds one row per key date, due date
--    and stage (30, 7 or 1 days before), so each reminder happens once. Moving
--    or finishing a date starts a new set for its next due date. Server only.
-- 2. notification_settings.key_dates is the email opt-out. The in-app
--    reminder always appears.
-- 3. queue_key_date_reminders() inserts the rows due today and, in the same
--    transaction, one in-app notification for each. Each stage has two spare
--    days, so a missed run is caught up; the text says the days really left.
--    A monthly date skips the 30-day stage: it would come the day after the
--    last one was marked done.
-- 4. claim_key_date_reminders() expires rows that no longer hold (done, moved,
--    past, property deleted, older than 3 days), then hands the email drain
--    the rest. send-lease-reminders sends them on its 06:30 UTC run, behind
--    the same reminders_delivery_enabled flag.
-- 5. Cron queue-key-date-reminders, 06:25 UTC: 00:25 CST / 01:25 CDT, when the
--    UTC date is the Central date. The slot was free on 2026-12-27.
--
-- Account deletion removes these rows with their key dates (cascade).
--
-- Rollback: rollbacks/20261227232242_key_date_reminders.rollback.sql.

create table public.property_key_date_reminders (
  id uuid primary key default gen_random_uuid(),
  key_date_id uuid not null references public.property_key_dates(id) on delete cascade,
  due_date date not null,
  days_before integer not null check (days_before in (30, 7, 1)),
  delivery_status text not null default 'pending' check (delivery_status in ('pending', 'claimed', 'sent', 'suppressed', 'failed', 'expired')),
  attempt_count integer not null default 0,
  claimed_at timestamptz,
  delivered_at timestamptz,
  resend_message_id text,
  created_at timestamptz not null default now(),
  unique (key_date_id, due_date, days_before)
);

create index property_key_date_reminders_delivery_idx
  on public.property_key_date_reminders (delivery_status, created_at);

alter table public.property_key_date_reminders enable row level security;

create policy property_key_date_reminders_service_role_only
  on public.property_key_date_reminders
  for all
  to service_role
  using (true)
  with check (true);

revoke all on table public.property_key_date_reminders from anon, authenticated;
grant select, insert, update, delete on table public.property_key_date_reminders to service_role;

comment on table public.property_key_date_reminders is
  'One row per key date, due date and stage (30, 7 or 1 days before). queue_key_date_reminders inserts it with the in-app notification; send-lease-reminders claims it and stamps the email outcome. Server only.';

alter table public.notification_settings add column key_dates boolean not null default true;

comment on column public.notification_settings.key_dates is
  'Email opt-out for key date reminders. The in-app reminder always appears.';

alter table public.notifications drop constraint notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
  check (notification_type = any (array['maintenance', 'lease', 'payment', 'system', 'lease_signed', 'lease_executed', 'lease_finalize_failed', 'maintenance_created', 'maintenance_status', 'lease_renewal_reminder', 'application_received', 'rent_late', 'key_date_due']));

create function public.property_key_date_name(p_kind text, p_label text)
returns text
language sql
immutable
set search_path = ''
as $function$
  select coalesce(p_label, case p_kind
    when 'insurance' then 'Insurance'
    when 'license' then 'License or registration'
    when 'property_tax' then 'Property tax'
    when 'inspection' then 'Inspection'
    else 'Other'
  end)
$function$;

comment on function public.property_key_date_name(text, text) is
  'SQL twin of keyDateName (src/components/key-dates/key-date-labels.ts).';

revoke all on function public.property_key_date_name(text, text) from public, anon, authenticated;

create function public.queue_key_date_reminders(p_key_date_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    with due as (
      select k.id, k.due_date, s.days_before
        from public.property_key_dates k
        join public.properties p
          on p.id = k.property_id
         and p.owner_user_id = k.owner_user_id
        cross join (values (30, 28), (7, 5), (1, 0)) as s(days_before, last_day)
       where k.completed_on is null
         and p.status <> 'inactive'
         and (p_key_date_id is null or k.id = p_key_date_id)
         and k.due_date - current_date between s.last_day and s.days_before
         and not (s.days_before = 30 and k.repeat_months is not distinct from 1)
         and not exists (
           select 1
             from public.property_key_date_reminders x
            where x.key_date_id = k.id
              and x.due_date = k.due_date
              and x.days_before = s.days_before
         )
       order by k.due_date, k.id
       limit 10000
    ), added as (
      insert into public.property_key_date_reminders (key_date_id, due_date, days_before)
      select due.id, due.due_date, due.days_before from due
      on conflict (key_date_id, due_date, days_before) do nothing
      returning key_date_id, due_date
    )
    select k.owner_user_id,
           k.property_id,
           public.property_key_date_name(k.kind, k.label) as key_date_name,
           p.name as property_name,
           a.due_date,
           a.due_date - current_date as days_left
      from added a
      join public.property_key_dates k on k.id = a.key_date_id
      join public.properties p on p.id = k.property_id
  loop
    perform public.create_notification(
      r.owner_user_id,
      'key_date_due',
      'Key date coming up',
      r.key_date_name || ' for ' || r.property_name || ' is due '
        || case r.days_left
             when 0 then 'today'
             when 1 then 'tomorrow'
             else 'in ' || r.days_left || ' days'
           end
        || ', ' || to_char(r.due_date, 'Mon FMDD, YYYY') || '.',
      'property',
      r.property_id,
      '/properties/' || r.property_id
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

comment on function public.queue_key_date_reminders(uuid) is
  'Cron queue-key-date-reminders (06:25 UTC). One reminder row and one in-app key_date_due notification per open key date, due date and stage (30, 7, 1 days before, each with two spare days for a missed run; a monthly date has no 30-day stage). p_key_date_id limits it to one date (tests). service_role only.';

revoke all on function public.queue_key_date_reminders(uuid) from public, anon, authenticated;
grant execute on function public.queue_key_date_reminders(uuid) to service_role;

create function public.claim_key_date_reminders(p_limit integer default 100, p_key_date_id uuid default null)
returns table(id uuid, owner_user_id uuid, owner_email text, owner_name text, subscription_status text, subscription_plan text, property_id uuid, property_name text, key_date_name text, due_date date, days_left integer)
language plpgsql
security definer
set search_path = public
as $function$
begin
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;

  update public.property_key_date_reminders a
     set delivery_status = 'expired'
   where (p_key_date_id is null or a.key_date_id = p_key_date_id)
     and (a.delivery_status = 'pending' or (a.delivery_status = 'claimed' and a.claimed_at < now() - interval '1 hour'))
     and (
       a.due_date < current_date
       or a.created_at < now() - interval '3 days'
       or not exists (
         select 1
           from public.property_key_dates k
           join public.properties p
             on p.id = k.property_id
            and p.owner_user_id = k.owner_user_id
          where k.id = a.key_date_id
            and k.due_date = a.due_date
            and k.completed_on is null
            and p.status <> 'inactive'
       )
     );

  return query
  with claimed as (
    update public.property_key_date_reminders a
       set delivery_status = 'claimed',
           claimed_at = now(),
           attempt_count = a.attempt_count + 1
     where a.id in (
       select x.id
         from public.property_key_date_reminders x
        where (p_key_date_id is null or x.key_date_id = p_key_date_id)
          and (x.delivery_status = 'pending' or (x.delivery_status = 'claimed' and x.claimed_at < now() - interval '1 hour'))
        order by x.due_date, x.id
          for update skip locked limit p_limit
     )
    returning a.id, a.key_date_id, a.due_date
  )
  select c.id,
         k.owner_user_id,
         u.email::text,
         u.full_name::text,
         u.subscription_status::text,
         u.subscription_plan::text,
         k.property_id,
         p.name::text,
         public.property_key_date_name(k.kind, k.label),
         c.due_date,
         c.due_date - current_date
    from claimed c
    join public.property_key_dates k on k.id = c.key_date_id
    join public.properties p on p.id = k.property_id
    join public.users u on u.id = k.owner_user_id
   order by c.due_date, c.id;
end;
$function$;

comment on function public.claim_key_date_reminders(integer, uuid) is
  'Claim for the key date emails send-lease-reminders sends. Expires rows whose date is done, moved, past, on a deleted property or queued over 3 days ago, then claims up to p_limit pending (or 1-hour-stale claimed) rows FOR UPDATE SKIP LOCKED. service_role only.';

revoke all on function public.claim_key_date_reminders(integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_key_date_reminders(integer, uuid) to service_role;

select cron.schedule('queue-key-date-reminders', '25 6 * * *', $$select public.queue_key_date_reminders()$$);
