-- Rollback of 20261228165514_full_account_deletion.sql. Accounts already
-- deleted stay deleted: their documents and vendors have no auth.users row, so
-- those two foreign keys come back NOT VALID.
select cron.unschedule('purge-deleted-accounts');
drop function if exists public.purge_deleted_accounts();

CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    raise exception 'Cannot delete account with active leases. Please end all leases first.';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  update public.activity set description = '[deleted user activity]' where user_id = p_user_id;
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

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      status = 'inactive'
  where id = p_user_id;
end;
$function$;

create or replace function public.process_account_deletions()
returns void
language plpgsql
security definer
set search_path = public
as $$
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
    exception when others then
      -- log failure but continue processing other users
      raise warning 'process_account_deletions: failed to anonymize user %: %', v_user.id, sqlerrm;
      v_failed := v_failed + 1;
    end;
  end loop;

  raise notice 'process_account_deletions: processed %, failed %', v_processed, v_failed;
end;
$$;

alter table public.documents
	drop constraint documents_owner_user_id_fkey,
	add constraint documents_owner_user_id_fkey
		foreign key (owner_user_id) references auth.users (id) on delete set null not valid;
alter table public.vendors
	drop constraint vendors_owner_user_id_fkey,
	add constraint vendors_owner_user_id_fkey
		foreign key (owner_user_id) references auth.users (id) on delete cascade not valid;

-- NOT VALID: queued photo rows may wait for storage-cleanup.
alter table public.storage_object_deletions
	drop constraint storage_object_deletions_bucket_id_check,
	add constraint storage_object_deletions_bucket_id_check
		check (bucket_id in ('tenant-documents', 'maintenance-photos')) not valid;

alter table public.users drop column anonymized_at;
