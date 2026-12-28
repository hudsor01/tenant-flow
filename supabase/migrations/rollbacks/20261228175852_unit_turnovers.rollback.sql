-- Rolls back 20261228175852_unit_turnovers.sql. Units left 'maintenance' by a
-- turnover stay so until the owner changes them.

create or replace function public.sync_unit_status_from_lease()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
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

create or replace function public.notify_maintenance_email()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
	v_url    text;
	v_secret text;
	v_email  text;
begin
	if tg_op = 'UPDATE' and new.status is not distinct from old.status then
		return new;
	end if;

	select value into v_url    from public.app_config where key = 'maintenance_email.url';
	select value into v_secret from public.app_config where key = 'reminders.drain_secret';
	if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
		return new;
	end if;

	-- The synthetic CI owners write many requests: skip the call. The function
	-- checks this again, with every other suppression.
	select email into v_email from public.users where id = new.owner_user_id;
	if public.is_notification_suppressed(v_email) then
		return new;
	end if;

	perform net.http_post(
		url     := v_url,
		body    := jsonb_build_object(
			'request_id', new.id,
			'event',      case when tg_op = 'INSERT' then 'created' else 'status_changed' end,
			'status',     new.status,
			'changed_at', clock_timestamp()
		),
		headers := jsonb_build_object(
			'Content-Type',  'application/json',
			'Authorization', 'Bearer ' || v_secret
		),
		timeout_milliseconds := 5000
	);

	return new;
end;
$function$;

drop trigger maintenance_request_room_owner on public.maintenance_requests;
drop function public.maintenance_request_room_owner();
alter table public.maintenance_requests drop column inspection_room_id;
drop function public.finish_unit_turnover(uuid);
drop function public.start_unit_turnover(uuid);
drop table public.unit_turnovers;
