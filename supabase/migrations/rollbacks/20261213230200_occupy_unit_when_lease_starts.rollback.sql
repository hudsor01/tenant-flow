-- Rollback of 20261213230200_occupy_unit_when_lease_starts.sql: the trigger
-- occupies a unit when its lease becomes active, whatever its start date.

select cron.unschedule('occupy-started-lease-units');

drop function if exists public.occupy_units_for_started_leases();

CREATE OR REPLACE FUNCTION public.sync_unit_status_from_lease()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.lease_status = 'active' and (old is null or old.lease_status != 'active') then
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
    ) then
      update public.units set status = 'available'
        where id = new.unit_id and status <> 'inactive';
    end if;
  end if;

  return new;
end;
$function$;
