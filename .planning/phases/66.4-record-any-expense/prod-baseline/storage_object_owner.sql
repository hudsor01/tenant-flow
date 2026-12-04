CREATE OR REPLACE FUNCTION public.storage_object_owner(p_bucket text, p_name text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case p_bucket
    when 'avatars' then
      nullif((storage.foldername(p_name))[1], '')::uuid
    when 'property-images' then
      (select p.owner_user_id from public.properties p
        where p.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'inspection-photos' then
      (select i.owner_user_id from public.inspections i
        where i.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'maintenance-photos' then
      (select m.owner_user_id from public.maintenance_requests m
        where m.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'tenant-documents' then
      case (storage.foldername(p_name))[1]
        when 'property' then
          (select p.owner_user_id from public.properties p
            where p.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'lease' then
          (select l.owner_user_id from public.leases l
            where l.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'tenant' then
          (select t.owner_user_id from public.tenants t
            where t.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'maintenance_request' then
          (select m.owner_user_id from public.maintenance_requests m
            where m.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'inspection' then
          (select i.owner_user_id from public.inspections i
            where i.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        else null
      end
    else null
  end;
$function$

