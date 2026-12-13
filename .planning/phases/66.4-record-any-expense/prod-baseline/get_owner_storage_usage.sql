CREATE OR REPLACE FUNCTION public.get_owner_storage_usage(p_owner uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)
  from storage.objects o
  where o.bucket_id in ('avatars','property-images','inspection-photos','maintenance-photos','tenant-documents')
    and coalesce(o.owner, public.storage_object_owner(o.bucket_id, o.name)) = p_owner;
$function$

