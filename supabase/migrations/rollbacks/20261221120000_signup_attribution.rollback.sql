-- Rollback of 20261221120000_signup_attribution.sql: production as it was
-- before it (read 2026-12-21).
--
-- Deploy order does not matter for the app: the browser keeps sending
-- `attribution` in the sign-up's metadata, and with the trigger gone nothing
-- reads it. Dropping public.signup_attribution deletes every attribution row;
-- the copies in auth.users.raw_user_meta_data stay, so the rows can be
-- rebuilt from them.
--
-- anonymize_deleted_user goes back first, so it never names a dropped table:
-- production's body, pg_get_functiondef verbatim (md5(prosrc)
-- 6d41905775f2ed5c762108ece25311bc). The signature is unchanged, so CREATE OR
-- REPLACE keeps its ACL, {postgres=X/postgres,service_role=X/postgres}, and
-- its comment.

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

drop trigger if exists record_signup_attribution_trigger on auth.users;
drop function if exists public.record_signup_attribution();
drop table if exists public.signup_attribution;
