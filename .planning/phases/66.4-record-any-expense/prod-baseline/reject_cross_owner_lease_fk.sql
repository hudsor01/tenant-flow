CREATE OR REPLACE FUNCTION public.reject_cross_owner_lease_fk()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.unit_id is distinct from old.unit_id
     and new.unit_id is not null
     and not exists (
       select 1 from public.units u
       where u.id = new.unit_id
         and u.owner_user_id = new.owner_user_id
     )
  then
    raise exception 'Cannot assign a unit owned by a different account to this lease'
      using errcode = '42501',
        detail = 'The new unit_id must reference a unit owned by the lease owner (owner_user_id).';
  end if;

  if new.primary_tenant_id is distinct from old.primary_tenant_id
     and new.primary_tenant_id is not null
     and not exists (
       select 1 from public.tenants t
       where t.id = new.primary_tenant_id
         and t.owner_user_id = new.owner_user_id
     )
  then
    raise exception 'Cannot assign a tenant owned by a different account to this lease'
      using errcode = '42501',
        detail = 'The new primary_tenant_id must reference a tenant owned by the lease owner (owner_user_id).';
  end if;

  return new;
end;
$function$

