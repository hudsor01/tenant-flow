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
