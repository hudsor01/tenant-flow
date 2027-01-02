-- Rollback of _performance_advisor_cleanup.sql: the two overlapping blogs read
-- rules and the eight duplicate indexes come back, the feedback index goes.
set local lock_timeout = '5s';

drop policy "blogs_select_anon" on public.blogs;
drop policy "blogs_select_authenticated" on public.blogs;

create policy "blogs_select_published" on public.blogs
  for select to anon, authenticated
  using (status = 'published'::text);

create policy "blogs_select_admin" on public.blogs
  for select to authenticated
  using ((select public.is_admin()));

drop index public.owner_feedback_owner_user_id_idx;

create index idx_documents_entity_type_entity_id on public.documents using btree (entity_type, entity_id);
create index idx_expenses_maintenance_request_id on public.expenses using btree (maintenance_request_id);
create index idx_expenses_status_active on public.expenses using btree (id) where (status = 'active'::text);
create index idx_lease_reminders_lease_id on public.lease_reminders using btree (lease_id);
create index idx_processed_internal_events_event_name on public.processed_internal_events using btree (event_name);
create index idx_units_property_id on public.units using btree (property_id);
create index idx_user_feature_access_user_id on public.user_feature_access using btree (user_id);
create index idx_user_tour_progress_user_id on public.user_tour_progress using btree (user_id);
