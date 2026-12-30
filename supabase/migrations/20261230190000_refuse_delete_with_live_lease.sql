-- Deleting a property or unit with a live lease (2026-12-30).
--
-- 1. Deleting a property or unit in the app only sets status 'inactive'. With
--    a lease still active or out for signature, that lease kept charging rent
--    and sending reminders for a property no longer on any list. Deleting a
--    tenant was already refused; a property and a unit now are too, on every
--    path. Only for a signed-in owner: anonymize_deleted_user() runs with no
--    auth.uid(), checks active leases itself, and must not be stopped by a
--    lease that nobody signed.
-- 2. The units of a deleted property no longer count toward the plan's unit
--    limit. Deleting a property leaves its units' own status alone, so they
--    went on using up the plan. The rest of the function is unchanged.
-- 3. A signed-in owner cannot bring a deleted property or unit back, or add a
--    unit to a deleted property or move one in or out. The app has no way to do
--    any of these, and each would be a way past the plan limits, which are
--    checked only when a record is added.
-- 4. No lease becomes active or goes out for signature on a deleted property or
--    unit, whoever writes it: sending a draft left behind would bring back (1).

create function public.refuse_delete_with_live_lease()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_live boolean;
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if tg_table_name = 'units' then
    select exists (
      select 1 from public.leases l
      where l.unit_id = new.id
        and l.lease_status in ('active', 'pending_signature')
    ) into v_live;
    if v_live then
      raise exception 'Unit % has a lease that is active or out for signature. End or cancel the lease, then delete the unit.', new.unit_number
        using errcode = 'P0001', hint = 'live_lease';
    end if;
    return new;
  end if;

  select exists (
    select 1 from public.leases l
    join public.units u on u.id = l.unit_id
    where u.property_id = new.id
      and l.lease_status in ('active', 'pending_signature')
  ) into v_live;
  if v_live then
    raise exception '% has a lease that is active or out for signature. End or cancel the lease, then delete the property.', new.name
      using errcode = 'P0001', hint = 'live_lease';
  end if;
  return new;
end;
$function$;

comment on function public.refuse_delete_with_live_lease() is
  'Trigger: refuses an owner''s soft delete (status inactive) of a property or unit with an active or pending_signature lease. Hint live_lease.';

revoke all on function public.refuse_delete_with_live_lease() from public, anon, authenticated;

create trigger trg_property_delete_refused_with_live_lease
  before update of status on public.properties
  for each row
  when (new.status = 'inactive' and old.status is distinct from 'inactive')
  execute function public.refuse_delete_with_live_lease();

create trigger trg_unit_delete_refused_with_live_lease
  before update of status on public.units
  for each row
  when (new.status = 'inactive' and old.status is distinct from 'inactive')
  execute function public.refuse_delete_with_live_lease();

create function public.refuse_restore_of_deleted()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'inactive' and new.status is distinct from 'inactive' then
    raise exception 'This % was deleted and can''t be brought back.',
      case tg_table_name when 'units' then 'unit' else 'property' end
      using errcode = 'P0001', hint = 'deleted_record';
  end if;

  if tg_table_name = 'units' then
    if (tg_op = 'INSERT' or new.property_id is distinct from old.property_id) and exists (
      select 1 from public.properties p
      where p.id in (old.property_id, new.property_id) and p.status = 'inactive'
    ) then
      raise exception 'The property was deleted, so units can''t be added to it or moved.'
        using errcode = 'P0001', hint = 'deleted_record';
    end if;
  end if;
  return new;
end;
$function$;

comment on function public.refuse_restore_of_deleted() is
  'Trigger: refuses an owner setting a deleted (inactive) property or unit back to a live status, or adding or moving a unit to or from a deleted property. Hint deleted_record.';

revoke all on function public.refuse_restore_of_deleted() from public, anon, authenticated;

create trigger trg_property_restore_refused
  before update of status on public.properties
  for each row
  execute function public.refuse_restore_of_deleted();

create trigger trg_unit_restore_refused
  before insert or update of status, property_id on public.units
  for each row
  execute function public.refuse_restore_of_deleted();

create function public.refuse_live_lease_on_deleted()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.lease_status not in ('active', 'pending_signature') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.lease_status in ('active', 'pending_signature')
       and new.unit_id is not distinct from old.unit_id then
      return new;
    end if;
  end if;

  if exists (
    select 1 from public.units u
    join public.properties p on p.id = u.property_id
    where u.id = new.unit_id
      and (u.status = 'inactive' or p.status = 'inactive')
  ) then
    raise exception 'The property or unit on this lease was deleted. Choose another unit first.'
      using errcode = 'P0001', hint = 'deleted_record';
  end if;
  return new;
end;
$function$;

comment on function public.refuse_live_lease_on_deleted() is
  'Trigger: refuses a lease becoming active or pending_signature on a deleted (inactive) unit or property. A lease already live keeps moving. Hint deleted_record.';

revoke all on function public.refuse_live_lease_on_deleted() from public, anon, authenticated;

create trigger trg_lease_refused_on_deleted
  before insert or update of lease_status, unit_id on public.leases
  for each row
  execute function public.refuse_live_lease_on_deleted();

create or replace function public.enforce_unit_plan_limit()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
DECLARE
  v_limit  integer;
  v_admin  boolean;
  v_count  integer;
BEGIN
  SELECT units_limit, is_admin
    INTO v_limit, v_admin
  FROM public.get_user_plan_limits(NEW.owner_user_id);

  IF v_admin OR v_limit < 0 THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.units
  WHERE owner_user_id = NEW.owner_user_id
    AND status <> 'inactive'
    AND EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = units.property_id
        AND p.status <> 'inactive'
    );

  IF v_count >= v_limit THEN
    RAISE EXCEPTION
      'plan_limit_exceeded: units (% / % used)', v_count, v_limit
      USING
        ERRCODE = 'P0001',
        HINT    = 'plan_limit_exceeded',
        DETAIL  = format(
          '{"resource":"units","used":%s,"limit":%s,"upgrade_source":"unit_limit_gate"}',
          v_count, v_limit
        );
  END IF;

  RETURN NEW;
END;
$function$;
