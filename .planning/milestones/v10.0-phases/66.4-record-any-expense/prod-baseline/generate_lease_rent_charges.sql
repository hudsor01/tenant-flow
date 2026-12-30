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
$function$

