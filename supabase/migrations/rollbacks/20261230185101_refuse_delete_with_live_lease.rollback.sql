-- Rollback of 20261230185101_refuse_delete_with_live_lease.sql

drop trigger if exists trg_property_delete_refused_with_live_lease on public.properties;
drop trigger if exists trg_unit_delete_refused_with_live_lease on public.units;
drop function if exists public.refuse_delete_with_live_lease();
drop trigger if exists trg_property_restore_refused on public.properties;
drop trigger if exists trg_unit_restore_refused on public.units;
drop function if exists public.refuse_restore_of_deleted();
drop trigger if exists trg_lease_refused_on_deleted on public.leases;
drop function if exists public.refuse_live_lease_on_deleted();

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
    AND status <> 'inactive';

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
