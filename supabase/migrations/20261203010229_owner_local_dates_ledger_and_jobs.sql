-- Owner-local dates, part 3 of 3: the rent ledger and the server-side jobs
-- (phase 66.3.1, DATE-01 / DATE-02 / DATE-03).
--
-- Parts 1 and 2 (_owner_local_dates_dashboard, _owner_local_dates_analytics)
-- created public.owner_local_day(p_today) and moved eleven owner RPCs onto
-- the owner's day. This part moves the last four and documents the functions
-- that keep the UTC day on purpose. Across the three parts exactly the 15
-- owner RPCs of the research inventory are dropped and re-created.
--
-- Owner RPCs (drop the production identity, create with
-- `p_today date default current_date` last, revoke from public, anon and
-- authenticated, grant exactly production's set: authenticated only):
--   get_collection_rate(uuid, date)  -> (uuid, date, date)   stable
--   get_lease_ledger_summary(uuid)   -> (uuid, date)         stable
--   reverse_charge(uuid)             -> (uuid, date)         volatile
--   reverse_receipt(uuid)            -> (uuid, date)         volatile
-- Each reads the owner's day only through public.owner_local_day(p_today),
-- which accepts the browser's day within one day of the UTC day and
-- otherwise falls back to the UTC day. An old client that omits p_today
-- gets the default, which is the UTC day: the behaviour before this file.
-- Volatility, SECURITY DEFINER and search_path are production's.
-- owner_local_day is STABLE, so the two STABLE functions may call it.
--
-- Collection rate (DATE-01): p_month now defaults to null and resolves to
-- the first of the owner's month (coalesce(p_month, date_trunc('month',
-- v_today)::date)); before, the default was the first of the UTC month, so
-- in the US evening of a month's last day the KPI read the next month.
--
-- Late status (DATE-01): get_lease_ledger_summary counts a charge late when
-- due_date + the lease's grace days is before the owner's day. The client's
-- ledger-math isLate compares on the same local day (66.3.1-06), so the
-- ledger rows and the summary agree.
--
-- Reversal dates (DATE-02): reverse_receipt, and the receipt reversals that
-- reverse_charge cascades, write received_date as the owner's bounded day,
-- not the UTC day. The charge reversal itself copies period_start and
-- due_date from the charge and reads no day. A client day outside the bound
-- (for example 1999-01-01) cannot backdate an entry: the UTC day is used.
-- The ledger is append-only, so reversals written before this file keep
-- the dates they were written with; correcting them would need reversals of
-- reversals and is out of scope.
--
-- DROP removes production's COMMENT ON FUNCTION for the four owner RPCs, so
-- each is re-commented on its new identity.
--
-- Server-side and quota functions keep the UTC day (DATE-03). They run from
-- pg_cron or from an Edge Function, with no owner browser to supply a day.
-- Each is re-created with CREATE OR REPLACE from production's
-- pg_get_functiondef text, verbatim except for the marker comment lines
-- above its day read (`UTC day on purpose (66.3.1 DATE-03)` or
-- `UTC month on purpose (66.3.1 DATE-03`), placed inside the body so they are
-- stored in prosrc. The signature does not change and CREATE OR REPLACE
-- keeps the ACL and the comment, so this file neither drops, revokes nor
-- grants on them.
--   job                    UTC schedule  Central time                 function
--   expire-leases          23:00 daily   17:00 CST / 18:00 CDT, same  expire_leases()
--   generate-rent-charges  05:00 daily   23:00 CST prev / 00:00 CDT   generate_rent_charges()
--                                                                     -> generate_lease_rent_charges(null)
--   queue-lease-reminders  06:00 daily   00:00 CST / 01:00 CDT, same  queue_lease_reminders()
-- No schedule produces a wrong charge date or an early expiry for a Central
-- owner, so no schedule changes. meter_esign_send (called by the
-- lease-signature Edge Function) counts the 25/month quota on the UTC month,
-- and get_esign_usage_current_month shows that same window so the display
-- never disagrees with the meter.
--
-- Documented residuals, no code: start_lease_ledger (owner-called) has no
-- current_date of its own; it calls generate_lease_rent_charges and
-- inherits its UTC-month bound. get_maintenance_stats is unchanged by
-- decision: the client already sends a local month-start instant.
--
-- Pure ASCII. The four owner RPC bodies are production's with only the day
-- edits; the five server bodies are production's with only the comment
-- lines and the statement terminator added.

drop function if exists public.get_collection_rate(uuid, date);

create function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)
returns TABLE(scheduled numeric, collected numeric, rate numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_pct constant numeric := 100;
begin
  if p_user_id != (select auth.uid()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  p_month := coalesce(p_month, date_trunc('month', v_today)::date);

  return query
  with sched as (
    select coalesce(sum(l.rent_amount), 0)::numeric(10,2) as s
    from public.leases l
    where l.owner_user_id = p_user_id
      and l.lease_status in ('active', 'ended', 'expired', 'terminated')
      and l.start_date <= (p_month + interval '1 month' - interval '1 day')::date
      and (l.end_date is null or l.end_date >= p_month)
  ),
  coll as (
    select coalesce(sum(rr.amount), 0)::numeric(10,2) as c
    from public.rent_receipts rr
    where rr.owner_user_id = p_user_id
      and rr.received_date >= p_month
      and rr.received_date < (p_month + interval '1 month')::date
  )
  select
    sched.s,
    coll.c,
    case when sched.s > 0 then round(coll.c / sched.s * v_pct, 1) else 0 end
  from sched, coll;
end;
$function$;

revoke all on function public.get_collection_rate(uuid, date, date) from public, anon, authenticated;
grant execute on function public.get_collection_rate(uuid, date, date) to authenticated;

comment on function public.get_collection_rate(uuid, date, date) is
  'Owner-scoped collection-rate KPI source (LEDGER-08, D-08): scheduled (Sum rent_amount of leases active in p_month), collected (Sum receipts in p_month), rate = collected / scheduled as a percentage (0-100), honest 0 when scheduled = 0. Single integer->numeric cast on rent_amount; no cents. p_month defaults to the first of the owner month, from p_today bounded by owner_local_day (66.3.1 DATE-01). Guards p_user_id = auth.uid() (42501). authenticated-executable.';

drop function if exists public.get_lease_ledger_summary(uuid);

create function public.get_lease_ledger_summary(p_lease_id uuid, p_today date default current_date)
returns TABLE(charges_total numeric, credits_total numeric, receipts_total numeric, balance numeric, late_count integer, late_amount numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_owner uuid := (select auth.uid());
  v_grace integer;
begin
  select greatest(coalesce(l.grace_period_days, 0), 0)
    into v_grace
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  return query
  with c as (
    select * from public.rent_charges
    where lease_id = p_lease_id and owner_user_id = v_owner
  ),
  r as (
    select * from public.rent_receipts
    where lease_id = p_lease_id and owner_user_id = v_owner
  )
  select
    coalesce(sum(c.amount) filter (where c.amount > 0), 0),
    coalesce(sum(c.amount) filter (where c.amount < 0), 0),
    coalesce((select sum(amount) from r), 0),
    coalesce(sum(c.amount), 0) - coalesce((select sum(amount) from r), 0),
    coalesce(count(*) filter (
      where c.type in ('rent', 'late_fee', 'manual_charge')
        and c.reverses_id is null
        and not exists (select 1 from c v where v.reverses_id = c.id)
        and c.due_date + v_grace < v_today
        and c.amount > coalesce(
          (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    )::int, 0),
    coalesce(sum(
      c.amount - coalesce(
        (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    ) filter (
      where c.type in ('rent', 'late_fee', 'manual_charge')
        and c.reverses_id is null
        and not exists (select 1 from c v where v.reverses_id = c.id)
        and c.due_date + v_grace < v_today
        and c.amount > coalesce(
          (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)
    ), 0)
  from c;
end;
$function$;

revoke all on function public.get_lease_ledger_summary(uuid, date) from public, anon, authenticated;
grant execute on function public.get_lease_ledger_summary(uuid, date) to authenticated;

comment on function public.get_lease_ledger_summary(uuid, date) is
  'Owner-scoped derived summary for one lease (LEDGER-03): signed balance = Sum(charges) - Sum(receipts), split totals, and DERIVED late_count/late_amount: a charge is late once due_date + the lease grace_period_days is before the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-01). A charge that has been reversed is void and never counts as late (F1). CTEs are owner-scoped as well as lease-scoped (F2). Guards lease ownership (42501). authenticated-executable.';

drop function if exists public.reverse_charge(uuid);

create function public.reverse_charge(p_charge_id uuid, p_today date default current_date)
returns void
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_owner  uuid := (select auth.uid());
  v_charge public.rent_charges;
begin
  select * into v_charge from public.rent_charges where id = p_charge_id;
  if v_charge.id is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.leases
    where id = v_charge.lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if v_charge.reverses_id is not null then
    return;
  end if;

  if exists (select 1 from public.rent_charges where reverses_id = p_charge_id) then
    return;
  end if;

  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id
  )
  values (
    v_charge.lease_id, v_charge.owner_user_id, v_charge.type, -v_charge.amount,
    v_charge.period_start, v_charge.due_date,
    'Reversal of ' || coalesce(v_charge.description, 'entry'), p_charge_id
  );

  insert into public.rent_receipts (
    charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id
  )
  select
    rr.charge_id, rr.lease_id, rr.owner_user_id, -rr.amount, rr.method,
    v_today, 'Reversal of receipt', rr.id
  from public.rent_receipts rr
  where rr.charge_id = p_charge_id
    and rr.reverses_id is null
    and not exists (
      select 1 from public.rent_receipts x where x.reverses_id = rr.id
    );
end;
$function$;

revoke all on function public.reverse_charge(uuid, date) from public, anon, authenticated;
grant execute on function public.reverse_charge(uuid, date) to authenticated;

comment on function public.reverse_charge(uuid, date) is
  'Owner-scoped atomic reversal of a charge (LEDGER-06, D-06): inserts an exact charge negation plus a paired negation for every receipt allocated to it, so the balance nets to zero with no orphan receipts. The paired receipt negations are dated on the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-02). Guards the charge''s lease ownership (42501). Reversing an already-reversed charge, or reversing a reversal itself (F4), is a no-op. authenticated-executable.';

drop function if exists public.reverse_receipt(uuid);

create function public.reverse_receipt(p_receipt_id uuid, p_today date default current_date)
returns void
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_today date := public.owner_local_day(p_today);
  v_owner   uuid := (select auth.uid());
  v_receipt public.rent_receipts;
begin
  select * into v_receipt from public.rent_receipts where id = p_receipt_id;
  if v_receipt.id is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.leases
    where id = v_receipt.lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if v_receipt.reverses_id is not null then
    return;
  end if;

  if exists (select 1 from public.rent_receipts where reverses_id = p_receipt_id) then
    return;
  end if;

  insert into public.rent_receipts (
    charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id
  )
  values (
    v_receipt.charge_id, v_receipt.lease_id, v_receipt.owner_user_id, -v_receipt.amount,
    v_receipt.method, v_today, 'Reversal of receipt', p_receipt_id
  );
end;
$function$;

revoke all on function public.reverse_receipt(uuid, date) from public, anon, authenticated;
grant execute on function public.reverse_receipt(uuid, date) to authenticated;

comment on function public.reverse_receipt(uuid, date) is
  'Owner-scoped atomic reversal of a standalone receipt (LEDGER-06, D-06): inserts exactly one exact negation so the receipt-reversal path has a server guarantee the negation matches the original. The negation is dated on the owner day (p_today bounded by owner_local_day, 66.3.1 DATE-02). Guards the receipt''s lease ownership (42501). Reversing an already-reversed receipt, or reversing a reversal itself (F4), is a no-op. authenticated-executable.';

CREATE OR REPLACE FUNCTION public.expire_leases()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lease record;
  v_expired_count integer := 0;
begin
  for v_lease in
    select id, owner_user_id
    from public.leases
    where lease_status = 'active'
      -- UTC day on purpose (66.3.1 DATE-03): runs from cron with no owner
      -- browser (expire-leases, 23:00 UTC = 17:00 CST / 18:00 CDT, the same
      -- Central calendar day). At 23:00 UTC the UTC date equals the Central
      -- date, so a lease expires after its last local day, never before.
      and end_date < current_date
    for update skip locked
  loop
    -- update lease status to expired
    update public.leases
    set lease_status = 'expired', updated_at = now()
    where id = v_lease.id;

    -- single-writer invariant (NOTIF-01): notification via create_notification
    perform public.create_notification(
      v_lease.owner_user_id,
      'lease',
      'Lease Expired',
      'A lease has expired and needs attention.',
      'lease',
      v_lease.id,
      '/leases/' || v_lease.id::text
    );

    v_expired_count := v_expired_count + 1;
  end loop;

  raise notice 'expire_leases: expired % leases', v_expired_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.generate_lease_rent_charges(p_lease_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_inserted integer;
begin
  with active_periods as (
    select
      l.id                as lease_id,
      l.owner_user_id     as owner_user_id,
      l.rent_amount       as rent_amount,
      l.ledger_start_date as ledger_start_date,
      gs::date            as period_start,
      greatest(
        gs::date + (
          least(
            l.payment_day,
            extract(day from (gs + interval '1 month' - interval '1 day'))::int
          ) - 1
        ),
        l.start_date
      )                   as due_date
    from public.leases l
    join lateral generate_series(
           greatest(date_trunc('month', l.ledger_start_date),
                    date_trunc('month', l.start_date)),
           -- UTC day on purpose (66.3.1 DATE-03): generates through the current
           -- UTC month (cron generate-rent-charges, 05:00 UTC, via
           -- generate_rent_charges(); also start_lease_ledger). period_start and
           -- due_date come from the period and payment_day, never the run day,
           -- so no charge date is wrong. Next month's charge appears up to 6
           -- hours early in the US evening of a month's last day (and when an
           -- owner starts tracking then via start_lease_ledger).
           date_trunc('month', current_date),
           interval '1 month') gs on true
    where l.ledger_start_date is not null
      and (p_lease_id is null or l.id = p_lease_id)
      and l.lease_status in ('active','ended','expired','terminated')
      and l.start_date <= (gs + interval '1 month' - interval '1 day')::date
      and (l.end_date is null or l.end_date >= gs::date)
  ),
  ins as (
    insert into public.rent_charges (lease_id, owner_user_id, type, amount, period_start, due_date, description)
    select
      lease_id,
      owner_user_id,
      'rent',
      rent_amount::numeric(10,2),
      period_start,
      due_date,
      'Monthly rent'
    from active_periods
    -- Rent due before tracking began is in the opening balance.
    where due_date >= ledger_start_date
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing
    returning 1
  )
  select count(*) into v_inserted from ins;

  return v_inserted;
end;
$function$;

CREATE OR REPLACE FUNCTION public.queue_lease_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lease record;
  v_days_until_expiry integer;
begin
  for v_lease in
    select id, end_date
    from public.leases
    where
      lease_status = 'active'
      -- UTC day on purpose (66.3.1 DATE-03): runs from cron with no owner
      -- browser (queue-lease-reminders, 06:00 UTC = 00:00 CST / 01:00 CDT,
      -- the same Central calendar day). At 06:00 UTC the UTC date equals the
      -- Central date, so the 30/7/1-day counts are exact for Central owners.
      and end_date >= current_date
      and end_date <= (current_date + interval '30 days')
  loop
    -- UTC day on purpose (66.3.1 DATE-03): the same UTC day as the window above.
    v_days_until_expiry := v_lease.end_date - current_date;

    -- check each threshold independently so multiple reminders can be queued
    -- if more than one threshold matches in the same function run

    -- 30-day reminder: queue when lease expires in exactly 30 days
    if v_days_until_expiry = 30 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '30_days', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;

    -- 7-day reminder: queue when lease expires in exactly 7 days
    if v_days_until_expiry = 7 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '7_days', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;

    -- 1-day reminder: queue when lease expires in exactly 1 day
    if v_days_until_expiry = 1 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '1_day', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.meter_esign_send(p_owner uuid, p_lease uuid)
 RETURNS TABLE(allowed boolean, used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan  text;
  v_used  integer;
  v_cap   constant integer := 25;
begin
  perform pg_advisory_xact_lock(hashtextextended('esign:' || p_owner::text, 0));

  select lower(coalesce(subscription_plan, '')) into v_plan
  from public.users
  where id = p_owner;

  if v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf') then
    insert into public.esign_events (owner_user_id, lease_id)
    values (p_owner, p_lease);
    return query select true, null::integer, v_cap, true;
    return;
  end if;

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = p_owner
    and event_type = 'send'
    -- UTC month on purpose (66.3.1 DATE-03): the 25/month e-sign quota is
    -- counted on the UTC month. The caller is the lease-signature Edge
    -- Function (service_role), with no owner browser.
    and created_at >= date_trunc('month', now());

  if v_used >= v_cap then
    return query select false, v_used, v_cap, false;
    return;
  end if;

  insert into public.esign_events (owner_user_id, lease_id)
  values (p_owner, p_lease);
  return query select true, v_used + 1, v_cap, false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_esign_usage_current_month()
 RETURNS TABLE(used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner    uuid := (select auth.uid());
  v_plan     text;
  v_status   text;
  v_used     integer;
  v_cap      constant integer := 25;
  v_paid     boolean;
  v_growth   boolean;
  v_max      boolean;
begin
  if v_owner is null then
    raise exception 'not authenticated'
      using errcode = '42501';
  end if;

  select lower(coalesce(subscription_plan, '')), subscription_status
    into v_plan, v_status
  from public.users
  where id = v_owner;

  -- The paid-feature statuses (GROWTH_AND_MAX_PLANS in _shared/tier-gate.ts).
  v_paid   := coalesce(v_status in ('active', 'trialing'), false);
  v_growth := v_paid and v_plan in ('growth',
                'price_1tvtaip3wcr53sdoqnue1inv', 'price_1tvtamp3wcr53sdon4kufrvn');
  v_max    := v_paid and v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf');

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = v_owner
    and event_type = 'send'
    -- UTC month on purpose (66.3.1 DATE-03, exempt): shows the quota window
    -- meter_esign_send enforces; a local month would disagree with the meter.
    and created_at >= date_trunc('month', now());

  return query select
    v_used,
    case when v_growth or v_max then v_cap else 0 end,
    v_max;
end;
$function$;
