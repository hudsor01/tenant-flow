-- Phase 72 (TURN-01, TURN-03): getting a unit ready again after a move-out.
--
-- One row per lease: when its turnover started and when the unit was ready.
-- Everything else on the checklist is read from the records it points at (the
-- move-out day, inspection, repairs and deposit), so nothing can disagree with
-- them and no step can block another.
--
-- maintenance_requests.inspection_room_id is the move-out room a repair came
-- from. One repair per room, so adding them twice cannot make copies.
--
-- sync_unit_status_from_lease and notify_maintenance_email are production's
-- bodies (md5(prosrc) 515022283431af3bab71d240da055d50,
-- 5dc7205d530b437b5982f5d114165287) with one change each; the
-- rollback holds the originals.
--
-- ROLLBACK: rollbacks/20261228175852_unit_turnovers.rollback.sql

create table public.unit_turnovers (
  lease_id uuid primary key references public.leases (id) on delete cascade,
  owner_user_id uuid not null references public.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  ready_at timestamptz
);
create index unit_turnovers_owner_user_id_idx on public.unit_turnovers (owner_user_id);
comment on table public.unit_turnovers is
  'A unit being readied after a lease: when it started and when the unit was ready. Written only by start_unit_turnover and finish_unit_turnover.';

alter table public.unit_turnovers enable row level security;
revoke all on table public.unit_turnovers from public, anon, authenticated;
grant select on table public.unit_turnovers to authenticated;
create policy unit_turnovers_select_own
  on public.unit_turnovers
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

-- Starts a lease's turnover, or reopens a finished one. A unit nobody holds
-- goes off the market; one still occupied does when the lease ends.
create function public.start_unit_turnover(p_lease_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_unit uuid;
  v_status text;
begin
  perform public.assert_owner_can_write();
  select l.unit_id, l.lease_status into v_unit, v_status
    from public.leases as l
   where l.id = p_lease_id and l.owner_user_id = (select auth.uid())
     for update;
  if not found or v_status = 'inactive' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if v_status not in ('active', 'ended', 'terminated', 'expired') then
    raise exception 'A turnover starts once a tenant has a lease to move out of.'
      using errcode = '22023';
  end if;
  insert into public.unit_turnovers (lease_id, owner_user_id)
  values (p_lease_id, (select auth.uid()))
  on conflict (lease_id) do update set ready_at = null;
  if v_status <> 'active' then
    update public.units set status = 'maintenance'
     where id = v_unit and status = 'available';
  end if;
end;
$function$;

-- Finishes it whatever is left to do: the checklist never gates. A unit held
-- by another lease keeps its status.
create function public.finish_unit_turnover(p_lease_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_unit uuid;
begin
  select l.unit_id into v_unit
    from public.leases as l
   where l.id = p_lease_id
     and l.owner_user_id = (select auth.uid())
     and l.lease_status <> 'inactive'
     for update;
  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update public.unit_turnovers set ready_at = now()
   where lease_id = p_lease_id and ready_at is null;
  if not found then
    raise exception 'This turnover is not under way.' using errcode = '22023';
  end if;
  update public.units set status = 'available'
   where id = v_unit and status = 'maintenance';
end;
$function$;

revoke all on function public.start_unit_turnover(uuid) from public, anon, authenticated;
revoke all on function public.finish_unit_turnover(uuid) from public, anon, authenticated;
grant execute on function public.start_unit_turnover(uuid) to authenticated;
grant execute on function public.finish_unit_turnover(uuid) to authenticated;

alter table public.maintenance_requests
  add column inspection_room_id uuid
    references public.inspection_rooms (id) on delete set null;
create unique index maintenance_requests_inspection_room_id_key
  on public.maintenance_requests (inspection_room_id);
comment on column public.maintenance_requests.inspection_room_id is
  'The move-out inspection room this repair was added from.';

-- A foreign key is checked past row level security, so the room's owner is
-- checked here.
create function public.maintenance_request_room_owner()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.inspection_room_id is not null and not exists (
    select 1 from public.inspection_rooms as r
      join public.inspections as i on i.id = r.inspection_id
     where r.id = new.inspection_room_id
       and i.owner_user_id = new.owner_user_id
  ) then
    raise exception 'Choose a room from one of your inspections.' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.maintenance_request_room_owner() from public, anon, authenticated;
create trigger maintenance_request_room_owner
  before insert or update of inspection_room_id, owner_user_id
  on public.maintenance_requests
  for each row execute function public.maintenance_request_room_owner();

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
      update public.units set status = case when exists (
          -- 2026-12-28: a turnover under way keeps the unit off the market.
          select 1 from public.unit_turnovers
          where lease_id = new.id and ready_at is null
        ) then 'maintenance' else 'available' end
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
	-- 2026-12-28: repairs added from a move-out inspection arrive together, and
	-- the owner has just picked them: no email for each.
	if tg_op = 'INSERT' and new.inspection_room_id is not null then
		return new;
	end if;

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
