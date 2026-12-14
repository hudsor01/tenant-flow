-- A unit is occupied from its lease's start date (dashboard audit follow-up,
-- 2026-12-13).
--
-- sync_unit_status_from_lease marked the unit occupied the moment a lease
-- became active, so a lease signed for next month showed its unit occupied
-- (and the occupancy tile at 100%) weeks early. Now:
--
-- 1. sync_unit_status_from_lease (body from production) occupies the unit
--    only when the lease has started, and frees a unit only when no other
--    STARTED active lease holds it.
-- 2. occupy_units_for_started_leases() occupies the unit of every active
--    lease that started in the last three days (today included; the
--    lookback covers a missed run) unless it is already occupied or deleted.
--    A unit an owner set by hand under a lease that started earlier is left
--    alone. Cron occupy-started-lease-units, 10 6 * * * (00:10 CST / 01:10
--    CDT), a free slot between queue-lease-reminders and its drain.
--
-- Production had no active lease with a future start date when this was
-- written, so no unit needs correcting.
--
-- Rollback: rollbacks/20261213224600_occupy_unit_when_lease_starts.rollback.sql

CREATE OR REPLACE FUNCTION public.sync_unit_status_from_lease()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- A lease occupies its unit from its start date. One that becomes active
  -- before then (signed early) leaves the unit as it is; the
  -- occupy-started-lease-units job occupies it on the day the lease starts.
  -- UTC day on purpose: a trigger has no owner day, and the job runs at
  -- 06:10 UTC, the start of the same Central calendar day.
  if new.lease_status = 'active' and (old is null or old.lease_status != 'active')
     and new.start_date <= current_date then
    update public.units set status = 'occupied'
      where id = new.unit_id and status <> 'inactive';
  end if;

  -- When a lease leaves active (ended / terminated / expired / soft-deleted
  -- 'inactive'), free the unit if no other active lease holds it. Never resurrect
  -- a soft-deleted (inactive) unit.
  if old.lease_status = 'active' and new.lease_status in ('ended', 'terminated', 'inactive', 'expired') then
    if not exists (
      select 1 from public.leases
      where unit_id = new.unit_id
      and id != new.id
      and lease_status = 'active'
      -- A lease that has not started does not hold the unit yet.
      and start_date <= current_date
    ) then
      update public.units set status = 'available'
        where id = new.unit_id and status <> 'inactive';
    end if;
  end if;

  return new;
end;
$function$;

create or replace function public.occupy_units_for_started_leases()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_count integer;
begin
  -- UTC day on purpose: runs from cron (occupy-started-lease-units, 06:10
  -- UTC = 00:10 CST / 01:10 CDT), when the UTC date is the Central date.
  update public.units u
  set status = 'occupied'
  where u.status not in ('occupied', 'inactive')
    and exists (
      select 1 from public.leases l
      where l.unit_id = u.id
        and l.lease_status = 'active'
        and l.start_date between current_date - 2 and current_date
    );
  get diagnostics v_count = row_count;
  raise notice 'occupy_units_for_started_leases: occupied % units', v_count;
end;
$function$;

comment on function public.occupy_units_for_started_leases() is
  'Cron occupy-started-lease-units (06:10 UTC): marks occupied the unit of each active lease that started in the last three days, unless the unit is already occupied or deleted. sync_unit_status_from_lease occupies a unit only once its lease has started, so a lease that became active early is picked up here on its start date. Not executable by any client role.';

revoke all on function public.occupy_units_for_started_leases() from public, anon, authenticated;

select cron.schedule(
  'occupy-started-lease-units',
  '10 6 * * *',
  $$select public.occupy_units_for_started_leases()$$
);
