-- QA 2026-11-29 F38/F39: a rent ledger the owner can rely on from the moment
-- tracking starts.
--
-- 1. Rent is charged from the tracking date forward. generate_rent_charges
--    charged every month from the START MONTH of ledger_start_date, so a
--    ledger started on Nov 29 (rent due the 1st) carried a November charge
--    due Nov 1, before tracking began: a tenant who had paid November showed
--    $3,200 late, and an owner who entered the $3,200 still owed as the
--    opening balance showed $6,400. Now a period is charged only when its due
--    date is on or after ledger_start_date; anything due earlier belongs in
--    the opening balance, which is "what the tenant owes on the start date".
--    Charges already written are untouched (the ledger is append-only); for
--    every tracked lease the months ahead are charged exactly as before.
--
-- 2. Starting tracking charges what is already due. start_lease_ledger wrote
--    only the opening line, so the ledger showed no rent until the 05:00 UTC
--    cron. It now generates the lease's due charges in the same transaction.
--    The cron's on-conflict guard keeps the nightly run from adding a second
--    charge for any month.
--
-- 3. The opening balance lists first. get_lease_ledger ordered by date only,
--    so a charge dated before the start (or on the same day) could precede
--    the opening line and the per-row running balance read wrong.
--
-- generate_lease_rent_charges(p_lease_id) holds the one generation rule: the
-- cron passes null (every tracked lease), start_lease_ledger passes its
-- lease. It is internal: callable by neither anon nor authenticated.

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

create or replace function public.generate_rent_charges()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  return public.generate_lease_rent_charges(null);
end;
$function$;

create or replace function public.start_lease_ledger(p_lease_id uuid, p_start_date date, p_opening_balance numeric)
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
        'receipts_sum', e.receipts_sum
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
