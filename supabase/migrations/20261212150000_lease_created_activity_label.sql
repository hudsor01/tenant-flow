-- Give the dashboard's "Lease created" activity row the lease's property and
-- unit, as every lifecycle row already has (dashboard audit 2026-12-12).
--
-- Before: log_lease_created_activity() (20260719200224) wrote
-- description = null, so the dashboard's Recent activity showed a bare
-- "Lease created" beside "Lease activated · Oak Ridge · Unit A", with no way
-- to tell which lease it was.
--
-- After:
--   1. public.lease_activity_unit_label(uuid) builds "<property> · <unit>"
--      from a unit id, through public.js_trim and the "Unit " prefix rule of
--      log_lease_lifecycle_activity() (20261203022837_js_trim_units_properties),
--      which is formatUnitLabel's rule in the app. The lifecycle function keeps
--      its own inline copy (it is not redefined here, so its production body is
--      untouched); lease-created-activity-label.test.ts fails if the two
--      copies ever differ.
--   2. log_lease_created_activity() writes that label as the description.
--   3. Existing "Lease created" rows with no description get the label of
--      their lease's current unit. A row whose lease is gone keeps null.
--
-- Prod body check before applying (the repo's only definition is
-- 20260719200224's):
--   select pg_get_functiondef('public.log_lease_created_activity()'::regprocedure);

create or replace function public.lease_activity_unit_label(p_unit_id uuid)
  returns text
  language plpgsql
  stable
  set search_path = public
as $function$
declare
  v_property text;
  v_unit text;
begin
  select p.name, u.unit_number
    into v_property, v_unit
    from units u
    left join properties p on p.id = u.property_id
   where u.id = p_unit_id;

  v_property := nullif(public.js_trim(v_property), '');
  v_unit := nullif(public.js_trim(v_unit), '');
  if v_unit is not null
     and (v_unit ~ '^#?[0-9]'
          or (v_unit ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,5}$'
              and (v_unit ~ '[0-9]' or v_unit = upper(v_unit)))) then
    v_unit := 'Unit ' || v_unit;
  end if;

  if v_property is not null and v_unit is not null then
    return v_property || ' ' || chr(183) || ' ' || v_unit;
  end if;
  return coalesce(v_property, v_unit);
end;
$function$;

revoke all on function public.lease_activity_unit_label(uuid) from public, anon, authenticated;

create or replace function public.log_lease_created_activity()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  insert into activity (user_id, activity_type, entity_type, entity_id, title, description, created_at)
  values (new.owner_user_id, 'leases', 'lease', new.id, 'Lease created',
          public.lease_activity_unit_label(new.unit_id), now());
  return new;
end;
$function$;

revoke all on function public.log_lease_created_activity() from public, anon, authenticated;

update public.activity a
   set description = public.lease_activity_unit_label(l.unit_id)
  from public.leases l
 where a.entity_type = 'lease'
   and a.title = 'Lease created'
   and a.description is null
   and a.entity_id::text = l.id::text;
