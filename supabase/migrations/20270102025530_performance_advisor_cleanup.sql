-- =============================================================================
-- Performance Advisor cleanup (2027-01-01)
-- =============================================================================
-- 1. ONE READ RULE PER ROLE ON blogs. A signed-in visitor used to be checked
--    against two SELECT policies. Visitors keep the published rule alone: anon
--    cannot execute is_admin(), so a rule that calls it fails every public blog
--    read with 42501. Signed-in users get one rule holding both conditions. Who
--    can read what does not change.
-- 2. owner_feedback.owner_user_id GETS AN INDEX. Deleting an owner cascades here.
-- 3. EIGHT DUPLICATE INDEXES GO. Each had never been used, backs no constraint,
--    and its column (or columns) lead another index that stays:
--      documents (entity_type, entity_id)        idx_documents_entity_created_at
--      expenses (maintenance_request_id)         idx_expenses_mr_date
--      expenses (id) where active                expenses_pkey
--      lease_reminders (lease_id)                lease_reminders_unique_per_lease_term
--      processed_internal_events (event_name)    ..._event_name_idempotency_key_key
--      units (property_id)                       idx_units_property_status
--      user_feature_access (user_id)             ..._user_id_feature_name_key
--      user_tour_progress (user_id)              ..._user_id_tour_key_key
--
-- The other unused indexes stay on purpose: half support foreign keys, and the
-- rest serve lookups that only matter once the tables hold more rows.
--
-- ROLLBACK: rollbacks/<version>_performance_advisor_cleanup.rollback.sql.
-- =============================================================================

-- Give up rather than queue behind a long query and hold up the app.
set local lock_timeout = '5s';

-- 1. ---------------------------------------------------------------------------
drop policy "blogs_select_published" on public.blogs;
drop policy "blogs_select_admin" on public.blogs;

create policy "blogs_select_anon" on public.blogs
  for select to anon
  using (status = 'published'::text);

create policy "blogs_select_authenticated" on public.blogs
  for select to authenticated
  using (status = 'published'::text or (select public.is_admin()));

-- 2. ---------------------------------------------------------------------------
create index owner_feedback_owner_user_id_idx
  on public.owner_feedback using btree (owner_user_id);

-- 3. ---------------------------------------------------------------------------
drop index public.idx_documents_entity_type_entity_id;
drop index public.idx_expenses_maintenance_request_id;
drop index public.idx_expenses_status_active;
drop index public.idx_lease_reminders_lease_id;
drop index public.idx_processed_internal_events_event_name;
drop index public.idx_units_property_id;
drop index public.idx_user_feature_access_user_id;
drop index public.idx_user_tour_progress_user_id;
