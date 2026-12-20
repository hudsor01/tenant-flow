-- Phase 66.5 follow-up: no date an owner writes can stop the late-rent queue
-- or the claim for every owner, or that owner's rent roll (PR #1171 review
-- cycle 5; D-05, D-11, D-12, D-24).
--
-- queue_rent_late_alerts and claim_rent_late_alerts are the first global
-- jobs to run the late rule: each global call reads every owner's ledger.
-- The rule and the queue's window added the lease grace period to the
-- charge's due date, two values an owner sets. Nothing bounded
-- leases.grace_period_days (no CHECK; only the app's zod schema caps it at
-- 30), and an owner may add a rent line with any due date. A sum past the
-- last day a date can hold raises 22008 and aborts the whole call, so one
-- owner's lease with grace 2147483647, or a rent line due 5874897-12-31 on a
-- lease with grace 1 or more, would stop every owner's alerts that day, and
-- a grace raised after an alert was queued would make the claim, and so the
-- drain, fail for every owner. get_rent_roll reads one owner's rows, and two
-- more of that owner's dates made it raise 22008 (items 2 and 3).
--
-- 1. leases_grace_period_days_check bounds grace_period_days to 0..30, the
--    app's zod bound; null still passes, as the nullable zod field allows.
--    Production held no grace outside 0..30 on 2026-12-17 (39 leases, grace
--    0 to 3), so no row is repaired here: ADD CONSTRAINT validates every row
--    at once, and a row out of range would abort this whole migration,
--    atomically.
-- 2. rent_charges_due_date_finite refuses an infinite due date; null still
--    passes (a line may have none). rent_charges_insert checks only the
--    owner and the lease, so an owner may add a line due -infinity. The rule
--    calls such a rent, late_fee or manual_charge line late while any of it
--    is owed, get_rent_roll's late date for it (due_date + grace) stays
--    -infinity, and its days late, v_today - min(late_on), raised 22008
--    (cannot subtract infinite dates) for every month the roll tracks that
--    lease. A line due infinity is never late and falls in no month.
--    Production held due dates only from 2026-11-01 to 2026-12-12 on
--    2026-12-17.
-- 3. leases_ledger_start_date_check holds ledger_start_date to a four-digit
--    year (0001-01-01 to 9999-12-31), the form the app's ledger date field
--    takes; null still passes (an untracked lease). start_lease_ledger
--    writes whatever date the owner passes, and a lease insert may carry
--    any. get_rent_roll's earliest_month truncates the owner's earliest
--    ledger_start_date to its month as a timestamptz, which raised 22008
--    when that month starts outside timestamptz's range (a date from
--    294277-01-01 on, or in November 4714 BC). Production held ledger start
--    dates only from 2026-11-01 to 2026-12-12 on 2026-12-17; check again
--    right before applying it that none is outside the bound, as one outside
--    it aborts the whole migration.
-- 4. rent_charge_is_late tests p_due_date < p_today - grace, not
--    p_due_date + grace < p_today: the same rule for every in-range value,
--    with nothing added to the owner's date. p_today is the UTC day in the
--    queue and the claim and owner_local_day's day in the ledger summary and
--    the rent roll, and grace is now at most 30, so p_today - grace stays in
--    range.
-- 5. queue_rent_late_alerts selects c.due_date between current_date - 3 -
--    grace and current_date - 1 - grace: the same 1-to-3-day window on the
--    late date, with nothing added to the owner's date. late_on
--    (due_date + grace) stays in its select list; only a row inside the
--    window reaches it, so that sum is in range.
-- 6. Two comments still described the drain as it was before review cycle
--    3. The rent_late_alerts.delivery_status comment called 'failed' any
--    send error, and claim_rent_late_alerts' step-2 comment called a claim
--    left over an hour a crashed run and attempt_count the tries. The drain
--    leaves a row 'claimed' for that reclaim on a gate lookup error, a
--    retryable send error, a malformed or thrown row, a failed stamp, the
--    send deadline or a run cut short, and stamps 'failed' only for a
--    refusal sendEmail does not retry; attempt_count counts claims. Both
--    comments now say so. The claim's code is unchanged: only that comment
--    in its body differs.
-- 7. The tenant_notices table comment (20261215015340_tenant_notices.sql)
--    still called each row a late-rent notice email attempt (PR #1171
--    review cycle 6; D-20, D-33). send-tenant-notice emails a late rent
--    notice when a rent line on it is late and an unpaid balance notice when
--    none is, and records both as kind late_rent, so the month's already-sent
--    check covers both. The comment now names both; the rest of its text is
--    unchanged.
--
-- get_rent_roll's body needs no change: it adds the grace to a due date only
-- inside its CASE, once rent_charge_is_late has called the line late, so for
-- a finite due date (item 2) that sum is before the owner's day, and item 3
-- keeps its earliest month in range. get_lease_ledger_summary only calls the
-- rule.
--
-- Each function starts from its live body, which equals the file that last
-- created it (md5(prosrc) compared 2026-12-17): rent_charge_is_late
-- 79e22d0ab0209bc3030e9253eaa17801 (20261215015149_rent_ledger_late_rule.sql),
-- queue_rent_late_alerts 0aaa43c7a9361b59759d97bf9b10d33b
-- (20261216041057_rent_late_followups.sql) and claim_rent_late_alerts
-- 0738750d6008f9de908386ebe019b5c8 (20261215015320_rent_late_alerts.sql).
-- Signatures, volatility, SECURITY DEFINER, search_path, revokes, grants and
-- function comments are restated unchanged; each function comment states its
-- rule in terms that still hold.
--
-- Rollback: rollbacks/20261218170056_rent_late_overflow_guard.rollback.sql.

alter table public.leases
  add constraint leases_grace_period_days_check
  check (grace_period_days between 0 and 30);

comment on constraint leases_grace_period_days_check on public.leases is
  'The app''s zod bound on the grace period (0 to 30 days; null allowed), enforced at the source so no row can push the late rule''s date math out of range.';

alter table public.rent_charges
  add constraint rent_charges_due_date_finite
  check (isfinite(due_date));

comment on constraint rent_charges_due_date_finite on public.rent_charges is
  'No infinite due date (null allowed: a line may have none), enforced at the source so no line can make get_rent_roll''s days late subtract an infinite late date.';

alter table public.leases
  add constraint leases_ledger_start_date_check
  check (ledger_start_date between date '0001-01-01' and date '9999-12-31');

comment on constraint leases_ledger_start_date_check on public.leases is
  'A four-digit year (0001-01-01 to 9999-12-31; null allowed), the form the app''s ledger date field takes, enforced at the source so get_rent_roll''s earliest month always truncates within timestamptz''s range.';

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
    and p_due_date < p_today - greatest(coalesce(p_grace, 0), 0)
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
       and c.due_date between current_date - 3 - greatest(coalesce(l.grace_period_days, 0), 0) and current_date - 1 - greatest(coalesce(l.grace_period_days, 0), 0)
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

  -- Step 2: claim. A claimed row older than an hour is one a run left
  -- unstamped (a crash or cut-short run, a gate or retryable send error, a
  -- malformed or thrown row, a failed stamp, the send deadline) and is
  -- claimed again; attempt_count counts claims, not sends. Rows that survived
  -- step 1 have their charge and lease, so the inner joins drop nothing.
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
  'Email lifecycle: pending = queued; claimed = taken by a drain run; a row the run did not stamp (a gate lookup error, a retryable send error such as 429, 5xx or no answer, a row that threw or came back malformed, a failed stamp, a row reached after the send deadline, a run cut short) stays claimed and a later run reclaims it after 1 hour; sent = Resend accepted; suppressed = an email gate said no (the in-app alert exists regardless); failed = Resend refused the message with a status sendEmail does not retry (one under 500 other than 401, 403, 409 or 429); expired = no longer late, or past the 3-day window, before a run stamped an outcome (a send whose sent stamp never landed can end here too).';

comment on table public.tenant_notices is
  'One row per late notice email attempt (a late rent or an unpaid balance notice, both kind late_rent). Written only by the send-tenant-notice Edge Function with the service role (pending, then sent or failed) and read by the owner''s late-notice dialog. Owners have SELECT only.';
