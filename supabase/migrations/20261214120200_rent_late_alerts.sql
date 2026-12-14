-- Phase 66.5: late-rent alerts, exactly once per charge (ROLL-02; D-11..D-14,
-- D-24, D-25, D-30, D-32).
--
-- 1. public.rent_late_alerts holds at most one row per rent charge: charge_id
--    is the primary key, so the once-only guarantee is the key itself (D-11).
--    Owners may read their own rows and write none: RLS with one SELECT
--    policy and no write policy (the lease_reminders template), and the
--    default ACL's write grants to the client roles are revoked as well. The
--    row holds ids, dates and delivery state only, no names or addresses, so
--    anonymize_deleted_user needs no change.
-- 2. notification_settings.rent_late is the email opt-out for these alerts
--    (D-14). The in-app alert always appears. The table-level grant and the
--    own-row UPDATE policy already cover a new column.
-- 3. public.unit_display_label is the SQL twin of formatUnitName
--    (src/lib/formatters/unit-label.ts), used in the notification text and by
--    the claim; the replay fixture compares the two on fixed inputs.
-- 4. public.queue_rent_late_alerts inserts one alert per non-voided `rent`
--    charge that became late within the last 3 days, ON CONFLICT (charge_id)
--    DO NOTHING, and calls create_notification('rent_late', ...) for exactly
--    the rows it inserted, in the same loop and transaction: the in-app alert
--    is exactly-once and never waits on the email flag (D-12, D-24). Owners
--    whose plan has lapsed are included (D-25). late_fee and manual_charge
--    lines never alert; a lease that is not tracked has no charges.
-- 5. public.claim_rent_late_alerts is the email drain's claim: it expires rows
--    that are no longer late or are outside the 3-day window, so turning the
--    email flag on never mails a backlog (Pitfall 8), then claims pending (or
--    one-hour-stale claimed) rows FOR UPDATE SKIP LOCKED and returns what the
--    email needs. p_charge_id claims one charge: the seam for the single
--    verification send before the flag is turned on (plan 26).
-- 6. public.invoke_send_rent_late_alerts posts to the send-rent-late-alerts
--    drain. Its body is production's invoke_send_lease_reminders
--    (pg_get_functiondef 2026-12-14, md5(prosrc)
--    3c94bff48804960ef8f8ac918d8e5da2, the WR-03 check-in that reports
--    'error' for an empty secret) with the rent_late keys. It is inert while
--    rent_late.drain_url is empty.
-- 7. app_config seeds: rent_late_delivery_enabled = 'false' and empty drain
--    URL, secret and Sentry monitor keys. The secret and URL are set by hand
--    after the deploy, never in a migration.
--
-- No job is scheduled here (D-32): real owners must not get a rent_late alert
-- before the client that renders it is deployed. A later owner-approved
-- migration (plan 25) schedules 'queue-rent-late-alerts' at '20 6 * * *'
-- (select public.queue_rent_late_alerts()) and 'send-rent-late-alerts-drain'
-- at '45 6 * * *' (select public.invoke_send_rent_late_alerts()). Both slots
-- were free on 2026-12-14. check_cron_health reads the job table generically
-- (it names no job), so it never needs a change for these jobs.
--
-- Rollback: rollbacks/20261214120200_rent_late_alerts.rollback.sql.

create table public.rent_late_alerts (
  charge_id uuid primary key references public.rent_charges(id) on delete cascade,
  lease_id uuid not null references public.leases(id) on delete cascade,
  owner_user_id uuid not null references public.users(id) on delete cascade,
  late_on date not null,
  delivery_status text not null default 'pending' check (delivery_status in ('pending', 'claimed', 'sent', 'suppressed', 'failed', 'expired')),
  attempt_count integer not null default 0,
  claimed_at timestamptz,
  notified_at timestamptz,
  emailed_at timestamptz,
  resend_message_id text,
  created_at timestamptz not null default now()
);

create index rent_late_alerts_delivery_status_created_at_idx
  on public.rent_late_alerts (delivery_status, created_at);
create index rent_late_alerts_owner_user_id_idx
  on public.rent_late_alerts (owner_user_id);
create index rent_late_alerts_lease_id_idx
  on public.rent_late_alerts (lease_id);

alter table public.rent_late_alerts enable row level security;

create policy rent_late_alerts_select_own
  on public.rent_late_alerts
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

revoke all on table public.rent_late_alerts from anon, authenticated;
grant select on table public.rent_late_alerts to authenticated;

comment on table public.rent_late_alerts is
  'One row per rent charge that became late (ROLL-02, D-11): charge_id is the primary key, so a charge alerts at most once. queue_rent_late_alerts inserts the row and the in-app rent_late notification in one transaction (notified_at); the send-rent-late-alerts drain claims rows through claim_rent_late_alerts and stamps the email outcome (delivery_status, emailed_at, resend_message_id). Owners have SELECT on their own rows only.';

comment on column public.rent_late_alerts.late_on is
  'The day the charge became late: due_date plus the lease grace period (null or negative = 0).';

comment on column public.rent_late_alerts.delivery_status is
  'Email lifecycle: pending = queued; claimed = taken by a drain run (reclaimable after 1 hour); sent = Resend accepted; suppressed = an email gate said no (the in-app alert exists regardless); failed = send error; expired = no longer late, or older than the 3-day window, before it was mailed.';

alter table public.notification_settings add column rent_late boolean not null default true;

comment on column public.notification_settings.rent_late is
  'Email opt-out for late-rent alerts (D-14). The in-app alert always appears; this controls the email only.';

create or replace function public.unit_display_label(p_unit_number text)
returns text
language sql
immutable
set search_path = ''
as $function$
  select case
    when u is null or u = '' then 'Unnamed unit'
    when u ~ '^#?[0-9]' then 'Unit ' || u
    when u !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,5}$' then u
    when u ~ '[0-9]' or u = upper(u) then 'Unit ' || u
    else u
  end
  from (select public.js_trim(p_unit_number) as u) s
$function$;

comment on function public.unit_display_label(text) is
  'SQL twin of formatUnitName (src/lib/formatters/unit-label.ts): js_trim the unit number; empty = Unnamed unit; a unit identifier (starts with a digit, or a one-word code of up to 6 characters holding a digit or written in capitals) = Unit <number>; anything else is a name and stands bare. Used by queue_rent_late_alerts and claim_rent_late_alerts.';

revoke all on function public.unit_display_label(text) from public, anon, authenticated;

create or replace function public.queue_rent_late_alerts(p_lease_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  r record;
  v_count integer := 0;
  v_amount numeric;
  v_due date;
  v_tenant text;
  v_property text;
  v_unit_number text;
begin
  -- UTC day on purpose (66.3.1 DATE-03, D-24, D-30): the cron job
  -- queue-rent-late-alerts runs at 06:20 UTC = 00:20 CST / 01:20 CDT, when the
  -- UTC date is the Central date. At 05:30 UTC it would still be the previous
  -- Central day and alert a day early (RESEARCH Pitfall 1).
  --
  -- The primary key is the once-only guarantee: a charge already alerted is
  -- skipped by the conflict, and only rows this run inserted are notified.
  -- No row lock on rent_charges: FOR UPDATE would conflict with the FK key
  -- share every receipt or reversal insert takes on its charge.
  for r in
    insert into public.rent_late_alerts (charge_id, lease_id, owner_user_id, late_on)
    select c.id,
           c.lease_id,
           c.owner_user_id,
           c.due_date + greatest(coalesce(l.grace_period_days, 0), 0)
      from public.rent_charges c
      join public.leases l
        on l.id = c.lease_id
       and l.owner_user_id = c.owner_user_id
     where c.type = 'rent'
       and c.reverses_id is null
       and not exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = c.owner_user_id)
       and (p_lease_id is null or c.lease_id = p_lease_id)
       and l.lease_status not in ('draft', 'pending_signature', 'inactive')
       and public.rent_charge_is_late(c.type, false, c.due_date, l.grace_period_days, c.amount, (select sum(rr.amount) from public.rent_receipts rr where rr.charge_id = c.id and rr.owner_user_id = c.owner_user_id), current_date)
       and c.due_date + greatest(coalesce(l.grace_period_days, 0), 0) between current_date - 3 and current_date - 1
     order by c.id
     limit 10000
    on conflict (charge_id) do nothing
    returning charge_id, lease_id, owner_user_id
  loop
    select c.amount,
           c.due_date,
           coalesce(
             nullif(btrim(t.name), ''),
             nullif(btrim(concat_ws(' ', t.first_name, t.last_name)), '')
           ),
           p.name,
           u.unit_number
      into v_amount, v_due, v_tenant, v_property, v_unit_number
      from public.rent_charges c
      join public.leases l
        on l.id = c.lease_id
       and l.owner_user_id = r.owner_user_id
      left join public.units u
        on u.id = l.unit_id
       and u.owner_user_id = r.owner_user_id
      left join public.properties p
        on p.id = u.property_id
       and p.owner_user_id = r.owner_user_id
      left join public.tenants t
        on t.id = l.primary_tenant_id
       and t.owner_user_id = r.owner_user_id
     where c.id = r.charge_id
       and c.owner_user_id = r.owner_user_id;

    perform public.create_notification(
      r.owner_user_id,
      'rent_late',
      'Rent is late',
      'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY') || ' is unpaid'
        || coalesce(' for ' || v_tenant, '')
        || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || '.',
      'lease',
      r.lease_id,
      '/leases/' || r.lease_id || '?tab=ledger'
    );

    update public.rent_late_alerts a
       set notified_at = now()
     where a.charge_id = r.charge_id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

comment on function public.queue_rent_late_alerts(uuid) is
  'Late-rent alert queue (ROLL-02, D-12, D-24, D-25). Inserts one rent_late_alerts row per non-voided rent charge whose late date (due_date + grace, clamped) is 1 to 3 days before the UTC day and that public.rent_charge_is_late calls late, on leases that are not draft, pending_signature or inactive; ON CONFLICT (charge_id) DO NOTHING. For each row it inserted it calls create_notification(rent_late, action /leases/<id>?tab=ledger) and stamps notified_at, in the same transaction. No plan filter. p_lease_id limits the run to one lease (integration tests never run the global form). Meant for cron queue-rent-late-alerts at 06:20 UTC, scheduled separately (D-32). service_role only.';

revoke all on function public.queue_rent_late_alerts(uuid) from public, anon, authenticated;
grant execute on function public.queue_rent_late_alerts(uuid) to service_role;

create or replace function public.claim_rent_late_alerts(p_limit integer default 100, p_charge_id uuid default null)
returns table(charge_id uuid, lease_id uuid, owner_user_id uuid, late_on date, attempt_count integer, owner_email text, owner_name text, subscription_status text, subscription_plan text, tenant_name text, property_name text, unit_label text, amount numeric, due_date date, grace_days integer)
language plpgsql
security definer
set search_path = public
as $function$
begin
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;

  -- Step 1: expire what must not be mailed. UTC day on purpose (66.3.1
  -- DATE-03): the drain runs at 06:45 UTC, the same Central day as the 06:20
  -- queue. A row expires when its charge is no longer a late, non-voided rent
  -- line on a live lease (paid, reversed, lease deleted), or when it is older
  -- than the queue's 3-day window, so a flag turned on later mails no backlog.
  update public.rent_late_alerts a
     set delivery_status = 'expired'
   where (p_charge_id is null or a.charge_id = p_charge_id)
     and (a.delivery_status = 'pending' or (a.delivery_status = 'claimed' and a.claimed_at < now() - interval '1 hour'))
     and (
       a.late_on < current_date - 3
       or a.created_at < now() - interval '3 days'
       or not exists (
         select 1
           from public.rent_charges c
           join public.leases l
             on l.id = c.lease_id
            and l.owner_user_id = a.owner_user_id
          where c.id = a.charge_id
            and c.owner_user_id = a.owner_user_id
            and c.type = 'rent'
            and l.lease_status not in ('draft', 'pending_signature', 'inactive')
            and public.rent_charge_is_late(
                  c.type,
                  (c.reverses_id is not null or exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = a.owner_user_id)),
                  c.due_date,
                  l.grace_period_days,
                  c.amount,
                  (select sum(rr.amount) from public.rent_receipts rr where rr.charge_id = c.id and rr.owner_user_id = a.owner_user_id),
                  current_date)
       )
     );

  -- Step 2: claim. A claimed row left over an hour (a crashed drain run) is
  -- claimed again; attempt_count counts the tries. Rows that survived step 1
  -- have their charge and lease, so the inner joins drop nothing.
  return query
  with claimed as (
    update public.rent_late_alerts a
       set delivery_status = 'claimed',
           claimed_at = now(),
           attempt_count = a.attempt_count + 1
     where a.charge_id in (
       select x.charge_id
         from public.rent_late_alerts x
        where (p_charge_id is null or x.charge_id = p_charge_id)
          and (x.delivery_status = 'pending' or (x.delivery_status = 'claimed' and x.claimed_at < now() - interval '1 hour'))
        order by x.created_at, x.charge_id
          for update skip locked limit p_limit
     )
    returning a.charge_id, a.lease_id, a.owner_user_id, a.late_on, a.attempt_count, a.created_at
  )
  select k.charge_id,
         k.lease_id,
         k.owner_user_id,
         k.late_on,
         k.attempt_count,
         usr.email::text,
         usr.full_name::text,
         usr.subscription_status::text,
         usr.subscription_plan::text,
         coalesce(
           nullif(btrim(t.name), ''),
           nullif(btrim(concat_ws(' ', t.first_name, t.last_name)), '')
         ),
         p.name::text,
         public.unit_display_label(u.unit_number),
         c.amount::numeric,
         c.due_date,
         greatest(coalesce(l.grace_period_days, 0), 0)
    from claimed k
    join public.rent_charges c on c.id = k.charge_id and c.owner_user_id = k.owner_user_id
    join public.leases l on l.id = k.lease_id and l.owner_user_id = k.owner_user_id
    join public.users usr on usr.id = k.owner_user_id
    left join public.units u on u.id = l.unit_id and u.owner_user_id = k.owner_user_id
    left join public.properties p on p.id = u.property_id and p.owner_user_id = k.owner_user_id
    left join public.tenants t on t.id = l.primary_tenant_id and t.owner_user_id = k.owner_user_id
   order by k.created_at, k.charge_id;
end;
$function$;

comment on function public.claim_rent_late_alerts(integer, uuid) is
  'Claim for the send-rent-late-alerts email drain (ROLL-02, D-24). Step 1 expires pending (or 1-hour-stale claimed) rows whose charge is no longer a late, non-voided rent line on a live lease (public.rent_charge_is_late on the UTC day) or that are outside the 3-day window, so turning rent_late_delivery_enabled on mails no backlog. Step 2 claims up to p_limit pending or 1-hour-stale claimed rows FOR UPDATE SKIP LOCKED (attempt_count + 1, claimed_at) and returns them with the owner email, name and plan, tenant, property, unit label, amount, due date and grace days; every join is filtered by the alert owner. p_charge_id restricts both steps to one charge (the single verification send). service_role only.';

revoke all on function public.claim_rent_late_alerts(integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_rent_late_alerts(integer, uuid) to service_role;

create or replace function public.invoke_send_rent_late_alerts()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $function$
declare
  v_url        text;
  v_secret     text;
  v_sentry     text;
  v_start      timestamptz := clock_timestamp();
  v_request_id bigint;
  v_status     text;
begin
  select value into v_url    from public.app_config where key = 'rent_late.drain_url';
  select value into v_secret from public.app_config where key = 'rent_late.drain_secret';

  if v_url is null or v_url = '' then
    return;
  end if;

  select net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || coalesce(v_secret, '')
    ),
    timeout_milliseconds := 5000
  ) into v_request_id;

  if coalesce(v_secret, '') <> '' and v_request_id is not null then
    v_status := 'ok';
  else
    v_status := 'error';
  end if;

  select value into v_sentry from public.app_config where key = 'sentry.cron.send_rent_late_alerts_url';

  if v_sentry is not null and v_sentry <> '' then
    perform net.http_post(
      url     := v_sentry,
      body    := jsonb_build_object(
        'status',      v_status,
        'environment', 'production',
        'duration',    round(extract(epoch from (clock_timestamp() - v_start))::numeric, 3)
      ),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 5000
    );
  end if;
end;
$function$;

comment on function public.invoke_send_rent_late_alerts() is
  'Drain invoker for the send-rent-late-alerts Edge Function, meant for cron send-rent-late-alerts-drain at 06:45 UTC (after the 06:20 queue, the same Central day), scheduled separately (D-32). Reads rent_late.drain_url and rent_late.drain_secret from app_config, returns at once while the URL is empty, posts to the drain with the shared Bearer, then posts a Sentry cron check-in (ok only when the secret is set and pg_net accepted the request) when sentry.cron.send_rent_late_alerts_url is set. The email itself waits on rent_late_delivery_enabled inside the function. Not executable by any client role; pg_cron runs it as postgres.';

revoke all on function public.invoke_send_rent_late_alerts() from public, anon, authenticated;

insert into public.app_config (key, value) values ('rent_late_delivery_enabled', 'false'), ('rent_late.drain_url', ''), ('rent_late.drain_secret', ''), ('sentry.cron.send_rent_late_alerts_url', '') on conflict (key) do nothing;
