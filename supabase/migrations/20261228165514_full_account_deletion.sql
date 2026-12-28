-- Account deletion that leaves no sign-in, contact or photo behind (Phase
-- 69.1, LEGAL-04).
--
-- Until now the job cleared the profile and kept the sign-in account (with its
-- email address), the emergency contact and the photo file, and gave the
-- records it keeps no end date. Now:
--   * anonymize_deleted_user also clears the emergency contact and the unused
--     identity check columns, queues the photo files for removal, and deletes
--     the auth.users row with its sessions, identities and sign-in log.
--   * It refuses while a paid subscription is set to renew, so nobody is
--     charged for an account they can no longer open. The app stops the
--     renewal when deletion is requested.
--   * purge_deleted_accounts deletes the kept records 7 years after that.
--
-- documents and vendors referenced auth.users, so deleting the sign-in would
-- have unlinked every document and deleted every vendor. They now reference
-- public.users, as every other owner table does.
--
-- Deploy storage-cleanup first: it refuses a bucket it does not know.
--
-- ROLLBACK: rollbacks/20261228165514_full_account_deletion.rollback.sql

alter table public.users add column anonymized_at timestamptz;
comment on column public.users.anonymized_at is
	'When account deletion ran. purge_deleted_accounts deletes the row and its records 7 years later.';

alter table public.documents
	drop constraint documents_owner_user_id_fkey,
	add constraint documents_owner_user_id_fkey
		foreign key (owner_user_id) references public.users (id) on delete cascade;
alter table public.vendors
	drop constraint vendors_owner_user_id_fkey,
	add constraint vendors_owner_user_id_fkey
		foreign key (owner_user_id) references public.users (id) on delete cascade;

alter table public.storage_object_deletions
	drop constraint storage_object_deletions_bucket_id_check,
	add constraint storage_object_deletions_bucket_id_check
		check (bucket_id in (
			'tenant-documents', 'maintenance-photos', 'avatars',
			'property-images', 'inspection-photos', 'bulk-imports'
		));

create or replace function public.anonymize_deleted_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_has_active_leases boolean;
begin
  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception 'user % not found', p_user_id;
  end if;

  select exists(
    select 1 from public.leases
    where owner_user_id = p_user_id and lease_status = 'active'
  ) into v_has_active_leases;

  if v_has_active_leases then
    raise exception 'Cannot delete account with active leases. Please end all leases first.'
      using errcode = 'TF001';
  end if;

  -- 2026-12-29: a paid subscription must have ended or be set to end.
  if exists (
    select 1 from public.users
    where id = p_user_id
      and subscription_id is not null
      and not coalesce(subscription_cancel_at_period_end, false)
      and coalesce(subscription_status, '') not in ('', 'canceled', 'expired', 'incomplete_expired')
  ) then
    raise exception 'Cannot delete account with a subscription set to renew.'
      using errcode = 'TF002';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  delete from public.activity where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.notifications_archive where user_id = p_user_id;
  delete from public.user_preferences where user_id = p_user_id;
  delete from public.notification_settings where user_id = p_user_id;

  -- Phase 66 (D-12). Applications belong to a departing owner; see header (c).
  -- Applications first: link_id is ON DELETE SET NULL against
  -- rental_application_links, so the reverse order would set-null rows that are
  -- being deleted in the same statement block.
  delete from public.rental_applications where owner_user_id = p_user_id;
  delete from public.rental_application_links where owner_user_id = p_user_id;

  -- 2026-11-25: funnel events stay as anonymous counts, unlinked.
  update public.analytics_events set user_id = null where user_id = p_user_id;
  delete from public.signup_attribution where user_id = p_user_id;
  delete from public.owner_feedback where owner_user_id = p_user_id;
  -- 2026-12-26: imported bank files, their rows with them.
  delete from public.bank_accounts where owner_user_id = p_user_id;
  -- 2026-12-26: private notes about tenants, and the emails sent to them.
  delete from public.tenant_communications where owner_user_id = p_user_id;
  -- 2026-12-27: property key dates, with the owner's notes on them.
  delete from public.property_key_dates where owner_user_id = p_user_id;

  -- 2026-12-29: the profile photo files, removed by storage-cleanup.
  insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
  select 'avatars', o.name, p_user_id::text
  from storage.objects as o
  where o.bucket_id = 'avatars'
    and o.name like p_user_id::text || '/%'
  on conflict (bucket_id, object_path) do nothing;

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      emergency_contact_name = null,
      emergency_contact_phone = null,
      emergency_contact_relationship = null,
      identity_verification_session_id = null,
      identity_verification_data = null,
      identity_verification_error = null,
      status = 'inactive',
      anonymized_at = now()
  where id = p_user_id;

  -- 2026-12-29: the sign-in itself, last. Its sessions, identities and
  -- factors cascade; the sign-in log names the email and has no foreign key.
  delete from auth.audit_log_entries where payload ->> 'actor_id' = p_user_id::text;
  delete from auth.users where id = p_user_id;
end;
$function$;

create or replace function public.process_account_deletions()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user record;
  v_processed integer := 0;
  v_failed integer := 0;
begin
  for v_user in
    select id
    from public.users
    where deletion_requested_at is not null
      and deletion_requested_at < now() - interval '30 days'
      and status != 'inactive'
    for update skip locked
  loop
    begin
      perform public.anonymize_deleted_user(v_user.id);
      v_processed := v_processed + 1;
    exception
      -- An active lease is the wait the app describes: tried again tomorrow.
      when sqlstate 'TF001' then
        v_failed := v_failed + 1;
      when others then
        -- log failure but continue processing other users
        raise warning 'process_account_deletions: failed to anonymize user %: %', v_user.id, sqlerrm;
        v_failed := v_failed + 1;
        begin
          insert into public.user_errors (user_id, error_type, error_code, error_message)
          values (v_user.id, 'application', 'ACCOUNT_DELETION_FAILED',
                  'Account deletion is due and did not run (' || sqlstate || ')');
        exception when others then
          raise warning 'process_account_deletions: the report failed (%)', sqlstate;
        end;
    end;
  end loop;

  raise notice 'process_account_deletions: processed %, failed %', v_processed, v_failed;
end;
$function$;

-- Deletes what account deletion kept, 7 years after it ran.
create or replace function public.purge_deleted_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user record;
  v_purged integer := 0;
begin
  for v_user in
    select u.id
    from public.users as u
    where u.anonymized_at < now() - interval '7 years'
    order by u.anonymized_at
    limit 100
    for update skip locked
  loop
    begin
      insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
      select o.bucket_id, o.name, v_user.id::text
      from storage.objects as o
      where coalesce(o.owner::text, o.owner_id) = v_user.id::text
        and o.bucket_id in ('tenant-documents', 'maintenance-photos', 'avatars',
                            'property-images', 'inspection-photos', 'bulk-imports')
      on conflict (bucket_id, object_path) do nothing;
      -- Documents before leases: the trigger that queues their files finds a
      -- signed lease's owner through the lease. Leases before tenants, which
      -- they restrict. Requests before the account, which they reference
      -- without a cascade.
      delete from public.documents where owner_user_id = v_user.id;
      delete from public.leases where owner_user_id = v_user.id;
      delete from public.maintenance_requests where owner_user_id = v_user.id;
      delete from public.users where id = v_user.id;
      v_purged := v_purged + 1;
    exception when others then
      raise warning 'purge_deleted_accounts: failed for %: %', v_user.id, sqlerrm;
    end;
  end loop;
  return v_purged;
end;
$function$;
revoke all on function public.purge_deleted_accounts()
	from public, anon, authenticated;
grant execute on function public.purge_deleted_accounts() to service_role;

select cron.schedule(
	'purge-deleted-accounts', '40 3 * * *',
	$$select public.purge_deleted_accounts()$$
);
