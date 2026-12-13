CREATE OR REPLACE FUNCTION public.enforce_storage_quota()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_limit_gb integer;
  v_used bigint;
  v_limit_bytes bigint;
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if coalesce(
       (select value from public.app_config where key = 'storage_enforcement_enabled'),
       'false'
     ) <> 'true' then
    return new;
  end if;

  if new.bucket_id not in (
       'avatars','property-images','inspection-photos','maintenance-photos','tenant-documents'
     ) then
    return new;
  end if;

  v_owner := coalesce(new.owner, (select auth.uid()));

  v_limit_gb := public.get_owner_storage_limit_gb(v_owner);
  if v_limit_gb < 0 then
    return new;
  end if;

  if exists (
       select 1 from public.users
       where id = v_owner and storage_grandfathered_at is not null
     ) then
    return new;
  end if;

  v_limit_bytes := v_limit_gb::bigint * 1024 * 1024 * 1024;
  v_used := public.get_owner_storage_usage(v_owner);

  if v_used >= v_limit_bytes then
    raise exception
      'plan_limit_exceeded: storage quota reached (% / % bytes used)', v_used, v_limit_bytes
      using
        errcode = 'PLIM1',
        hint = 'plan_limit_exceeded',
        detail = format(
          '{"resource":"storage","used":%s,"limit":%s,"upgrade_source":"storage_quota_gate"}',
          v_used, v_limit_bytes
        );
  end if;

  return new;
end;
$function$

