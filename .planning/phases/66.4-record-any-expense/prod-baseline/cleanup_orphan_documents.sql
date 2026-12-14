CREATE OR REPLACE FUNCTION public.cleanup_orphan_documents()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from public.documents d
  where (
    d.entity_type = 'property'
    and not exists (select 1 from public.properties p where p.id = d.entity_id)
  )
  or (
    d.entity_type = 'lease'
    and not exists (select 1 from public.leases l where l.id = d.entity_id)
  )
  or (
    d.entity_type = 'tenant'
    and not exists (select 1 from public.tenants t where t.id = d.entity_id)
  )
  or (
    d.entity_type = 'maintenance_request'
    and not exists (select 1 from public.maintenance_requests m where m.id = d.entity_id)
  )
  or (
    d.entity_type = 'inspection'
    and not exists (select 1 from public.inspections i where i.id = d.entity_id)
  );
end;
$function$

