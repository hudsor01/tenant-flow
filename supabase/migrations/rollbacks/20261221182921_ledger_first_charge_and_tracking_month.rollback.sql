-- Rollback of 20261221182921_ledger_first_charge_and_tracking_month.sql: production as it
-- was before it (md5(prosrc) read 2026-12-21).
--
-- Deploy the frontend that predates the migration FIRST. Its successor sends
-- p_balance_includes_month_rent or p_first_month_rent when the owner answers
-- the dialog's questions, and under this rollback PostgREST finds no
-- function with those arguments (PGRST202), so that start fails. A start
-- that sends neither keeps working either way.
--
-- generate_lease_rent_charges(uuid): production's body, the text of
-- 20261203010229_owner_local_dates_ledger_and_jobs.sql verbatim (md5(prosrc)
-- 89fb0d4aacff89b243ffb20639c7eb17). The start-month clamp returns, so
-- a lease that starts after its payment day is again charged a full first
-- month due on its start date, from the next cron run on, for any start
-- month the migration left uncharged (and not prorated). The signature is
-- unchanged, so CREATE OR REPLACE keeps the ACL, {postgres=X/postgres}.
--
-- get_lease_ledger(uuid): production's body, the text of
-- 20261201125304_lease_timeline_followups.sql verbatim (md5(prosrc)
-- c7ae21d279d2e790cc8fef5c5231bea2). CREATE OR REPLACE keeps the ACL.
--
-- start_lease_ledger: the five-argument function is dropped and the
-- three-argument one created with production's body, the text of
-- 20261130025651_ledger_charges_from_tracking_date.sql verbatim (md5(prosrc)
-- 2dca04307cc4dfaacef80980c973ed55). DROP + CREATE grants EXECUTE to PUBLIC and
-- the default-privilege roles, so it is revoked from public, anon,
-- authenticated and service_role and granted to authenticated: production's
-- ACL, {postgres=X/postgres,authenticated=X/postgres}.
--
-- The comments go back to the text each function carried before
-- (20260725021100 for start_lease_ledger, 20260726020701 for
-- get_lease_ledger; generate_lease_rent_charges had none). Rows written
-- while the migration was live (prorated first-month rent, a tracking
-- month's rent charge) stay: the ledger is append-only.
--
-- Pure ASCII.

create or replace function public.generate_lease_rent_charges(p_lease_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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

revoke all on function public.generate_lease_rent_charges(uuid) from public, anon, authenticated;

comment on function public.generate_lease_rent_charges(uuid) is null;

create or replace function public.get_lease_ledger(p_lease_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_owner  uuid := (select auth.uid());
  v_grace  integer;
  v_result jsonb;
begin
  select greatest(coalesce(l.grace_period_days, 0), 0)
    into v_grace
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  with entries as (
    select
      c.id                                       as id,
      'charge'::text                             as kind,
      c.type                                     as type,
      c.amount                                   as amount,
      coalesce(c.period_start, c.created_at::date) as entry_date,
      c.due_date                                 as due_date,
      c.due_date + v_grace                       as late_after,
      c.description                              as description,
      null::text                                 as method,
      c.reverses_id                              as reverses_id,
      null::uuid                                 as charge_id,
      coalesce(
        (select sum(rr.amount) from public.rent_receipts rr
          where rr.charge_id = c.id
            and rr.owner_user_id = v_owner),
        0)                                       as receipts_sum,
      c.created_at                               as created_at
    from public.rent_charges c
    where c.lease_id = p_lease_id
      and c.owner_user_id = v_owner
    union all
    select
      r.id                                       as id,
      'receipt'::text                            as kind,
      null::text                                 as type,
      r.amount                                   as amount,
      r.received_date                            as entry_date,
      null::date                                 as due_date,
      null::date                                 as late_after,
      r.description                              as description,
      r.method                                   as method,
      r.reverses_id                              as reverses_id,
      r.charge_id                                as charge_id,
      null::numeric                              as receipts_sum,
      r.created_at                               as created_at
    from public.rent_receipts r
    where r.lease_id = p_lease_id
      and r.owner_user_id = v_owner
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',           e.id,
        'kind',         e.kind,
        'type',         e.type,
        'amount',       e.amount,
        'entry_date',   e.entry_date,
        'due_date',     e.due_date,
        'late_after',   e.late_after,
        'description',  e.description,
        'method',       e.method,
        'reverses_id',  e.reverses_id,
        'charge_id',    e.charge_id,
        'receipts_sum', e.receipts_sum,
        'created_at',   e.created_at
      )
      -- QA 2026-11-29 F39: the opening line first, then by date, so each
      -- row's running balance builds on what was owed when tracking began.
      order by (e.kind = 'charge' and e.type = 'opening' and e.reverses_id is null) desc,
               e.entry_date asc,
               e.created_at asc
    ),
    '[]'::jsonb
  ) into v_result
  from entries e;

  return v_result;
end;
$function$;

revoke all on function public.get_lease_ledger(uuid) from public, anon, authenticated;
grant execute on function public.get_lease_ledger(uuid) to authenticated;

comment on function public.get_lease_ledger(uuid) is
  'Owner-scoped ordered jsonb entry stream (charges + receipts) for the chronological ledger UI (LEDGER-03). Each charge carries receipts_sum so the client derives paid/partial/unpaid. Every read is owner-scoped as well as lease-scoped, including the per-charge receipts_sum subquery (F2). Guards lease ownership (42501). authenticated-executable.';

drop function if exists public.start_lease_ledger(uuid, date, numeric, boolean, numeric);

create function public.start_lease_ledger(p_lease_id uuid, p_start_date date, p_opening_balance numeric)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_owner uuid := (select auth.uid());
begin
  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  if not exists (
    select 1 from public.leases
    where id = p_lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  update public.leases
  set ledger_start_date = p_start_date
  where id = p_lease_id and owner_user_id = v_owner;

  -- Opening balance line (signed; positive = owed). type='opening' is exempt
  -- from the sign-discipline CHECK so a negative opening (credit) is allowed.
  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description
  )
  values (
    p_lease_id, v_owner, 'opening', p_opening_balance, p_start_date, p_start_date,
    'Opening balance'
  );

  -- QA 2026-11-29 F38: the rent already due from the start date shows now,
  -- not after the nightly run.
  perform public.generate_lease_rent_charges(p_lease_id);
end;
$function$;

revoke all on function public.start_lease_ledger(uuid, date, numeric) from public, anon, authenticated, service_role;
grant execute on function public.start_lease_ledger(uuid, date, numeric) to authenticated;

comment on function public.start_lease_ledger(uuid, date, numeric) is
  'Owner-scoped "track since" onboarding (LEDGER-04, D-04): sets leases.ledger_start_date and inserts one type=''opening'' charge (signed dollars, positive = owed) dated at track-since, atomically. No history backfill. Guards lease ownership (42501). authenticated-executable.';
