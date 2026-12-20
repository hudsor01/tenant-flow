-- Rollback of 20261218170056_rent_late_overflow_guard.sql: production as it
-- was before it. Its three constraints are dropped, the last added first,
-- and their comments with them. Every other statement below is copied byte
-- for byte from the file that was live before: rent_charge_is_late with its
-- comment and revoke from 20261215015149_rent_ledger_late_rule.sql;
-- queue_rent_late_alerts with its comment, revoke and grant from
-- 20261216041057_rent_late_followups.sql; claim_rent_late_alerts with its
-- comment, revoke and grant, then the rent_late_alerts.delivery_status
-- comment, from 20261215015320_rent_late_alerts.sql; and the tenant_notices
-- table comment from 20261215015340_tenant_notices.sql. Signatures are
-- unchanged, so CREATE OR REPLACE keeps every ACL. Rolling back phase 66.5
-- further: run this first, then 20261216041057's rollback, then the
-- 2026121501* rollbacks, newest first.

alter table public.leases drop constraint leases_ledger_start_date_check;
alter table public.rent_charges drop constraint rent_charges_due_date_finite;
alter table public.leases drop constraint leases_grace_period_days_check;

create or replace function public.rent_charge_is_late(
  p_type text,
  p_is_voided boolean,
  p_due_date date,
  p_grace integer,
  p_amount numeric,
  p_paid numeric,
  p_today date
)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select p_type in ('rent', 'late_fee', 'manual_charge')
    and not p_is_voided
    and p_due_date + greatest(coalesce(p_grace, 0), 0) < p_today
    and p_amount > coalesce(p_paid, 0)
$function$;

comment on function public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date) is
  'The late-rent rule (Phase 66.5 D-05): a rent, late_fee or manual_charge line that is not voided (not a reversal and not reversed), whose due date plus the grace period (null or negative = 0) is before p_today, and whose amount exceeds what has been paid against it (null = 0). Callers: get_lease_ledger_summary, get_rent_roll, queue_rent_late_alerts, claim_rent_late_alerts. Not granted to any client role; callers are SECURITY DEFINER.';

revoke all on function public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date) from public, anon, authenticated;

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
  -- The primary key is the once-only guarantee. A charge already alerted is
  -- left out before the batch cap (NOT EXISTS): it stays a candidate for 3
  -- days, and the cap is applied before ON CONFLICT, so alerted charges with
  -- lower ids would otherwise fill the 10000 rows and a newly late charge
  -- could leave its window unalerted. ON CONFLICT still skips a charge a
  -- concurrent run inserted first. Only rows this run inserted are notified.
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
       and not exists (select 1 from public.rent_late_alerts a where a.charge_id = c.id)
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
      'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY')
        || coalesce(' for ' || v_tenant, '')
        || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || ' has not been paid in full.',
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
  'Late-rent alert queue (ROLL-02, D-12, D-24, D-25). Inserts one rent_late_alerts row per non-voided rent charge whose late date (due_date + grace, clamped) is 1 to 3 days before the UTC day and that public.rent_charge_is_late calls late, on leases that are not draft, pending_signature or inactive, skipping a charge that already has an alert row before the 10000-row batch cap; ON CONFLICT (charge_id) DO NOTHING covers a concurrent run. For each row it inserted it calls create_notification(rent_late, action /leases/<id>?tab=ledger) and stamps notified_at, in the same transaction. No plan filter. p_lease_id limits the run to one lease (integration tests never run the global form). Meant for cron queue-rent-late-alerts at 06:20 UTC, scheduled separately (D-32). service_role only.';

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

comment on column public.rent_late_alerts.delivery_status is
  'Email lifecycle: pending = queued; claimed = taken by a drain run (reclaimable after 1 hour); sent = Resend accepted; suppressed = an email gate said no (the in-app alert exists regardless); failed = send error; expired = no longer late, or older than the 3-day window, before it was mailed.';

comment on table public.tenant_notices is
  'One row per late-rent notice email attempt. Written only by the send-tenant-notice Edge Function with the service role (pending, then sent or failed) and read by the owner''s late-notice dialog. Owners have SELECT only.';
