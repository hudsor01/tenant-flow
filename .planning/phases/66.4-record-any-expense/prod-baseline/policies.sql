-- public.document_categories  owners delete own categories  DELETE  roles={authenticated}
create policy "owners delete own categories" on public.document_categories as permissive for DELETE to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.document_categories  owners insert own categories  INSERT  roles={authenticated}
create policy "owners insert own categories" on public.document_categories as permissive for INSERT to authenticated
  with check ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.document_categories  owners select own categories  SELECT  roles={authenticated}
create policy "owners select own categories" on public.document_categories as permissive for SELECT to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.document_categories  owners update own categories  UPDATE  roles={authenticated}
create policy "owners update own categories" on public.document_categories as permissive for UPDATE to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)))
  with check ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.documents  documents_delete_owner  DELETE  roles={authenticated}
create policy documents_delete_owner on public.documents as permissive for DELETE to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.documents  documents_insert_owner  INSERT  roles={authenticated}
create policy documents_insert_owner on public.documents as permissive for INSERT to authenticated
  with check ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.documents  documents_insert_requires_active_plan  INSERT  roles={authenticated}
create policy documents_insert_requires_active_plan on public.documents as restrictive for INSERT to authenticated
  with check (( SELECT assert_owner_can_write() AS assert_owner_can_write));

-- public.documents  documents_select  SELECT  roles={authenticated}
create policy documents_select on public.documents as permissive for SELECT to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.documents  documents_update_owner  UPDATE  roles={authenticated}
create policy documents_update_owner on public.documents as permissive for UPDATE to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)))
  with check ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.expenses  expenses_delete_owner  DELETE  roles={authenticated}
create policy expenses_delete_owner on public.expenses as permissive for DELETE to authenticated
  using ((maintenance_request_id IN ( SELECT maintenance_requests.id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = get_current_owner_user_id()))));

-- public.expenses  expenses_insert_owner  INSERT  roles={authenticated}
create policy expenses_insert_owner on public.expenses as permissive for INSERT to authenticated
  with check ((maintenance_request_id IN ( SELECT maintenance_requests.id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = get_current_owner_user_id()))));

-- public.expenses  expenses_insert_requires_active_plan  INSERT  roles={authenticated}
create policy expenses_insert_requires_active_plan on public.expenses as restrictive for INSERT to authenticated
  with check (( SELECT assert_owner_can_write() AS assert_owner_can_write));

-- public.expenses  expenses_select_owner  SELECT  roles={authenticated}
create policy expenses_select_owner on public.expenses as permissive for SELECT to authenticated
  using ((maintenance_request_id IN ( SELECT maintenance_requests.id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = get_current_owner_user_id()))));

-- public.expenses  expenses_update_owner  UPDATE  roles={authenticated}
create policy expenses_update_owner on public.expenses as permissive for UPDATE to authenticated
  using ((maintenance_request_id IN ( SELECT maintenance_requests.id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = get_current_owner_user_id()))))
  with check ((maintenance_request_id IN ( SELECT maintenance_requests.id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = get_current_owner_user_id()))));

-- public.maintenance_requests  maintenance_requests_delete_owner  DELETE  roles={authenticated}
create policy maintenance_requests_delete_owner on public.maintenance_requests as permissive for DELETE to authenticated
  using ((owner_user_id = ( SELECT get_current_owner_user_id() AS get_current_owner_user_id)));

-- public.maintenance_requests  maintenance_requests_insert_owner  INSERT  roles={authenticated}
create policy maintenance_requests_insert_owner on public.maintenance_requests as permissive for INSERT to authenticated
  with check (((owner_user_id = ( SELECT get_current_owner_user_id() AS get_current_owner_user_id)) AND (unit_id IN ( SELECT u.id
   FROM units u
  WHERE (u.owner_user_id = ( SELECT get_current_owner_user_id() AS get_current_owner_user_id))))));

-- public.maintenance_requests  maintenance_requests_insert_requires_active_plan  INSERT  roles={authenticated}
create policy maintenance_requests_insert_requires_active_plan on public.maintenance_requests as restrictive for INSERT to authenticated
  with check (( SELECT assert_owner_can_write() AS assert_owner_can_write));

-- public.maintenance_requests  maintenance_requests_select  SELECT  roles={authenticated}
create policy maintenance_requests_select on public.maintenance_requests as permissive for SELECT to authenticated
  using ((owner_user_id = ( SELECT auth.uid() AS uid)));

-- public.maintenance_requests  maintenance_requests_update_owner  UPDATE  roles={authenticated}
create policy maintenance_requests_update_owner on public.maintenance_requests as permissive for UPDATE to authenticated
  using ((owner_user_id = ( SELECT get_current_owner_user_id() AS get_current_owner_user_id)))
  with check ((owner_user_id = ( SELECT get_current_owner_user_id() AS get_current_owner_user_id)));

-- storage.objects  Owners delete tenant documents  DELETE  roles={authenticated}
create policy "Owners delete tenant documents" on storage.objects as permissive for DELETE to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))))));

-- storage.objects  Owners update tenant documents  UPDATE  roles={authenticated}
create policy "Owners update tenant documents" on storage.objects as permissive for UPDATE to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))))))
  with check (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))))));

-- storage.objects  Owners upload tenant documents  INSERT  roles={authenticated}
create policy "Owners upload tenant documents" on storage.objects as permissive for INSERT to authenticated
  with check (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))))));

-- storage.objects  Owners view tenant documents  SELECT  roles={authenticated}
create policy "Owners view tenant documents" on storage.objects as permissive for SELECT to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))))));

-- storage.objects  objects_insert_requires_active_plan  INSERT  roles={authenticated}
create policy objects_insert_requires_active_plan on storage.objects as restrictive for INSERT to authenticated
  with check (((bucket_id <> ALL (ARRAY['tenant-documents'::text, 'property-images'::text, 'maintenance-photos'::text, 'inspection-photos'::text])) OR ( SELECT owner_can_write() AS owner_can_write)));

