-- Rent ledger: the first charge, and the tracking month's rent (pre-campaign
-- fix list P1-2 and P1-10, 2026-12-21).
--
-- P1-2, THE DEFECT. A lease that starts Dec 18 with rent due the 1st, tracked
-- from Dec 18, was charged a full December: generate_lease_rent_charges
-- clamped the month's due date up to the lease start (greatest(<payment-day
-- date>, start_date), 20261128164030), so December's charge was "due Dec 18",
-- passed the due-date filter, and was late two days after. The Ledger tab
-- then dated the row Dec 1, because get_lease_ledger returned period_start
-- (the month key) as the entry date.
--
-- THE RULE NOW. A month's rent is due on its payment-day date and nothing
-- else, and a month is charged only when that date is on or after both the
-- tracking date and the lease start:
--   due_date >= greatest(ledger_start_date, start_date)
-- A lease that starts after its payment day gets no charge for its start
-- month; its first charge is the next month's. Leases that start on or
-- before their payment day, and every later month, are charged as before.
-- Charges already written are untouched (the ledger is append-only).
-- get_lease_ledger dates a charge by its due date, so no row is dated
-- before the lease start. Manual, late-fee, credit and opening lines already
-- have period_start = due_date; only rent rows move (the 1st -> the due day).
--
-- A PRORATED FIRST MONTH (the cheap variant). start_lease_ledger takes
-- p_first_month_rent: one type='rent' row for the lease's start month,
-- period_start the 1st of that month, due the day the lease starts,
-- described 'Prorated rent'. Refused (22023) unless 0 < amount <=
-- rent_amount, tracking starts in the lease's start month on or before the
-- start date, that month's payment-day date is before the start date (so the
-- generator charges nothing for it) and the lease's status is one the
-- generator charges. The row holds the month's unique slot
-- (uq_rent_charges_lease_period_rent), which the generator would not have
-- used. Not covered: a lease tracked from a month before its start month
-- (there is no dialog when the start month arrives); the owner uses Add line.
--
-- P1-10, THE DEFECT. Rent that fell due before the tracking date is never
-- charged; the dialog told the owner to put it in the opening balance. An
-- opening line belongs to no month (get_rent_roll: type <> 'opening'), so
-- the month tracking starts showed $0 charged for the unit and the lease was
-- missing from the collection rate's denominator (20261221013725's header
-- names this fix).
--
-- THE RULE NOW. start_lease_ledger takes p_balance_includes_month_rent.
-- When true it writes the tracking month's rent as that month's charge
-- (type='rent', rent_amount, period_start the 1st, due the payment-day date,
-- 'Monthly rent') and the opening line carries p_opening_balance -
-- rent_amount (zero is allowed). Total owed is the balance the owner
-- entered. Refused (22023) unless the month's payment-day date is before the
-- tracking date (else the generator charges it), on or after the lease start
-- (P1-2's rule), the lease has not ended before the month, the status is one
-- the generator charges, the balance is at least the rent (a smaller balance
-- means part of the month was paid before tracking, and there is no receipt
-- to hold that part) and the month has no rent row yet. The two new
-- arguments cannot both apply to one call: this one needs the month's due
-- date on or after the lease start, the prorated one before it.
--
-- ONE OPENING BALANCE. A second start_lease_ledger on a lease whose opening
-- line is not voided is refused (22023); nothing stopped a double opening
-- before. An opening line that was reversed does not count, so a start that
-- was reversed (reverse_charge) can be made again; the production correction
-- of an opening line that holds a month's rent relies on that. The lease row
-- is locked for the check.
--
-- NEW BEHAVIOUR TO EXPECT. A rent row written by p_balance_includes_month_rent
-- is due before the tracking date, so it can count as late at once: the Late
-- badge, Send late notice and the Rent Roll's days late appear, and the next
-- queue_rent_late_alerts run sends a "Rent is late" alert when the due date
-- is inside its window. A month whose rent row was reversed keeps its slot,
-- so neither the generator nor either new argument can charge it again.
--
-- PRODUCTION BODIES. Each function starts from production's prosrc
-- (md5(prosrc) read 2026-12-21), which equals the newest definition in this
-- repository byte for byte (same md5, computed with python hashlib over the
-- text between the $function$ markers):
--   generate_lease_rent_charges(uuid)
--     before 89fb0d4aacff89b243ffb20639c7eb17 (20261203010229)
--     after  b131dcf9dfa0166f0b2a3d767c2619a1
--   get_lease_ledger(uuid)
--     before c7ae21d279d2e790cc8fef5c5231bea2 (20261201125304)
--     after  aef06195c1a2cb05322745a97c046345
--   start_lease_ledger(uuid, date, numeric)
--     before 2dca04307cc4dfaacef80980c973ed55 (20261130025651)
--     after  50343334198b2f045933cc131a88df03 (uuid, date, numeric, boolean, numeric)
-- generate_lease_rent_charges: production's body with the clamp removed,
-- start_date carried through the CTE and the insert filter changed (the
-- period, the on-conflict arbiter and the "UTC day on purpose" comment are
-- production's). get_lease_ledger: production's body with one expression
-- changed. start_lease_ledger: production's statements in production's order
-- (plan check, ownership, ledger_start_date, opening line, generator), with
-- the lease read once for its terms and the three blocks above added.
--
-- ACL. generate_lease_rent_charges and get_lease_ledger keep their
-- signatures, so CREATE OR REPLACE keeps production's ACLs
-- ({postgres=X/postgres} and {postgres=X/postgres,authenticated=X/postgres});
-- both are restated. start_lease_ledger is DROPPED and created with two more
-- arguments (CREATE OR REPLACE would leave two overloads, which PostgREST
-- cannot choose between), and a new function is executable by PUBLIC and by
-- this project's default-privilege roles, so it is revoked from public,
-- anon, authenticated and service_role and granted to authenticated:
-- production's ACL, {postgres=X/postgres,authenticated=X/postgres}.
--
-- DEPLOY ORDER. Apply this first, then deploy the frontend. Both new
-- arguments have defaults, so the deployed bundle's three-argument call
-- resolves to the new function and behaves as before (plus the
-- one-opening-balance refusal). Callers of the functions, in this
-- repository: generate_rent_charges() (cron generate-rent-charges) and
-- start_lease_ledger call generate_lease_rent_charges by name; nothing in
-- SQL calls start_lease_ledger or get_lease_ledger.
--
-- EXISTING ROWS. Nothing is rewritten. A first-month charge already clamped
-- to a lease start, and an opening line that holds a month's rent, stay as
-- they are until the owner (or an operator, as the owner) reverses them.
--
-- Rollback: rollbacks/20261221182921_ledger_first_charge_and_tracking_month.rollback.sql.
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
      l.start_date        as start_date,
      gs::date            as period_start,
      gs::date + (
        least(
          l.payment_day,
          extract(day from (gs + interval '1 month' - interval '1 day'))::int
        ) - 1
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
    -- Rent due before tracking began is in the opening balance. Rent due
    -- before the lease began is not owed in full: that month is left to the
    -- owner (start_lease_ledger's prorated first month, or Add line).
    where due_date >= greatest(ledger_start_date, start_date)
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing
    returning 1
  )
  select count(*) into v_inserted from ins;

  return v_inserted;
end;
$function$;

revoke all on function public.generate_lease_rent_charges(uuid) from public, anon, authenticated;

comment on function public.generate_lease_rent_charges(uuid) is
  'The one rent generation rule (cron generate-rent-charges through generate_rent_charges(), and start_lease_ledger): one type=''rent'' charge per tracked lease per month, due on the month''s payment-day date, written only when that date is on or after both ledger_start_date and the lease start_date. Rent due before tracking began is in the opening balance; a start month that fell due before the lease began is not charged (start_lease_ledger''s prorated first month, or a manual line). Idempotent through uq_rent_charges_lease_period_rent. Internal: no anon, authenticated or service_role EXECUTE.';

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
      coalesce(c.due_date, c.period_start, c.created_at::date) as entry_date,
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
  'Owner-scoped ordered jsonb entry stream (charges + receipts) for the chronological ledger UI (LEDGER-03). A charge''s entry_date is its due date (then period_start, then the day it was created), so a rent charge is dated the day it is due, not the 1st of its month. Each charge carries receipts_sum and late_after; the opening line sorts first. Every read is owner-scoped as well as lease-scoped. Guards lease ownership (42501). authenticated-executable.';

drop function if exists public.start_lease_ledger(uuid, date, numeric);

create function public.start_lease_ledger(
  p_lease_id uuid,
  p_start_date date,
  p_opening_balance numeric,
  p_balance_includes_month_rent boolean default false,
  p_first_month_rent numeric default null
)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_owner uuid := (select auth.uid());
  v_lease record;
  v_opening numeric := p_opening_balance;
  v_month date;
  v_due date;
  v_first_month date;
  v_rows integer;
begin
  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  -- The lease row is locked, so two starts of one lease run one after the
  -- other and the second meets the first one's opening line.
  select l.start_date, l.end_date, l.rent_amount, l.payment_day, l.lease_status
    into v_lease
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner
     for update;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  -- One opening balance per ledger. A reversed opening line (and its
  -- reversal) does not count, so a start that was reversed can be redone.
  if exists (
    select 1 from public.rent_charges c
    where c.lease_id = p_lease_id
      and c.type = 'opening'
      and c.reverses_id is null
      and not exists (
        select 1 from public.rent_charges v where v.reverses_id = c.id
      )
  ) then
    raise exception 'Rent tracking has already started for this lease. Reverse its opening balance before starting again.'
      using errcode = '22023';
  end if;

  -- P1-10: the balance includes the tracking month's rent, which fell due
  -- before the tracking date, so generate_lease_rent_charges never charges
  -- it. It is recorded as that month's rent charge and taken out of the
  -- opening balance; the total owed is the balance the owner entered.
  if p_balance_includes_month_rent then
    v_month := date_trunc('month', p_start_date)::date;
    v_due := v_month + (
      least(
        v_lease.payment_day,
        extract(day from (v_month + interval '1 month' - interval '1 day'))::int
      ) - 1
    );

    if (v_due < p_start_date) is not true then
      raise exception 'This month''s rent is due on or after the tracking date, so it is added to the ledger automatically. Leave it out of the balance.'
        using errcode = '22023';
    end if;

    if (v_due >= v_lease.start_date
        and (v_lease.end_date is null or v_lease.end_date >= v_month)) is not true then
      raise exception 'This lease has no rent due in the month tracking starts, so the balance cannot include it.'
        using errcode = '22023';
    end if;

    if (v_lease.lease_status in ('active','ended','expired','terminated')) is not true then
      raise exception 'Rent is charged only on a lease that is active or has ended, so the balance cannot include this month''s rent.'
        using errcode = '22023';
    end if;

    if (p_opening_balance >= v_lease.rent_amount) is not true then
      raise exception 'The balance is less than the monthly rent. Answer No, and add the unpaid part of this month''s rent with Add line.'
        using errcode = '22023';
    end if;

    insert into public.rent_charges (
      lease_id, owner_user_id, type, amount, period_start, due_date, description
    )
    values (
      p_lease_id, v_owner, 'rent', v_lease.rent_amount::numeric(10,2), v_month, v_due,
      'Monthly rent'
    )
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'This month already has a rent charge on this lease''s ledger.'
        using errcode = '22023';
    end if;

    v_opening := p_opening_balance - v_lease.rent_amount;
  end if;

  -- P1-2: a prorated first month. The lease's start month fell due before
  -- the lease began, so generate_lease_rent_charges charges nothing for it;
  -- the owner's amount is that month's rent charge, due the day the lease
  -- starts. Only when tracking starts in that month, on or before the start
  -- date: rent due before the tracking date belongs in the opening balance.
  if p_first_month_rent is not null then
    v_first_month := date_trunc('month', v_lease.start_date)::date;

    if (round(p_first_month_rent, 2) > 0
        and round(p_first_month_rent, 2) <= v_lease.rent_amount) is not true then
      raise exception 'Enter a prorated rent above $0 and no more than the monthly rent.'
        using errcode = '22023';
    end if;

    if (v_first_month = date_trunc('month', p_start_date)::date
        and v_lease.start_date >= p_start_date
        and v_first_month + (
              least(
                v_lease.payment_day,
                extract(day from (v_first_month + interval '1 month' - interval '1 day'))::int
              ) - 1
            ) < v_lease.start_date
        and v_lease.lease_status in ('active','ended','expired','terminated')) is not true then
      raise exception 'Prorated first-month rent can be added only when tracking starts in the month the lease starts, on or before its start date, and that month''s rent fell due before the lease began.'
        using errcode = '22023';
    end if;

    insert into public.rent_charges (
      lease_id, owner_user_id, type, amount, period_start, due_date, description
    )
    values (
      p_lease_id, v_owner, 'rent', round(p_first_month_rent, 2), v_first_month,
      v_lease.start_date, 'Prorated rent'
    )
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'The lease''s first month already has a rent charge on this ledger.'
        using errcode = '22023';
    end if;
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
    p_lease_id, v_owner, 'opening', v_opening, p_start_date, p_start_date,
    'Opening balance'
  );

  -- QA 2026-11-29 F38: the rent already due from the start date shows now,
  -- not after the nightly run.
  perform public.generate_lease_rent_charges(p_lease_id);
end;
$function$;

revoke all on function public.start_lease_ledger(uuid, date, numeric, boolean, numeric) from public, anon, authenticated, service_role;
grant execute on function public.start_lease_ledger(uuid, date, numeric, boolean, numeric) to authenticated;

comment on function public.start_lease_ledger(uuid, date, numeric, boolean, numeric) is
  'Owner-scoped "track since" onboarding (LEDGER-04, D-04): sets leases.ledger_start_date, inserts one type=''opening'' charge (signed dollars, positive = owed) dated at track-since and generates the rent already due, atomically. p_balance_includes_month_rent records the tracking month''s rent (due before the tracking date) as that month''s charge and takes it out of the opening line. p_first_month_rent adds a prorated rent charge for a start month that fell due before the lease began. Refuses a second start while a non-voided opening line exists. Requires an active plan (assert_owner_can_write) and lease ownership (42501); refusals are 22023. authenticated-executable.';
