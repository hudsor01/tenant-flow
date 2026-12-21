-- Feedback from owners (pre-campaign fix list P0-5, 2026-12-21).
--
-- WHY. Before the Meta campaign starts, a trial owner needs a way to say what
-- works and what does not that takes under a minute, and the admin needs to
-- read it beside the account and the campaign that brought it. Until now the
-- only channels were the support inbox and the "Report a Bug" widget.
--
-- THE FLOW. The owner app's /feedback page posts three optional answers and
-- an optional 1-5 rating to the send-feedback Edge Function. The function
-- takes the owner from the Bearer token, trims and caps the answers, inserts
-- one row here with the service role, and emails the support inbox. The
-- admin page /admin/feedback reads the rows through
-- get_admin_owner_feedback(), newest first, joined to the account and to its
-- first campaign touch (public.signup_attribution).
--
-- ACCESS. Service role only on the table. RLS is on with no policy for anon
-- or authenticated, and every table privilege is revoked from them (default
-- ACLs grant a new public table to authenticated). An owner cannot read,
-- change or delete feedback after sending it. The one reader is the admin
-- function, SECURITY DEFINER behind is_admin().
--
-- PRIVACY. The answers are free text the owner chose to send. The row is
-- deleted when the account is anonymized (anonymize_deleted_user, below) and
-- cascades with a hard delete of the public.users row. The copy emailed to
-- the support inbox is not removed by either, and the privacy policy says so.
--
-- ROLLBACK: supabase/migrations/rollbacks/
-- 20261221163835_owner_feedback.rollback.sql.

-- -----------------------------------------------------------------------------
-- 1. The table
-- -----------------------------------------------------------------------------
create table public.owner_feedback (
	id uuid primary key default gen_random_uuid(),
	owner_user_id uuid not null references public.users (id) on delete cascade,
	liked text
		constraint owner_feedback_liked_check check (char_length(liked) <= 2000),
	disliked text
		constraint owner_feedback_disliked_check check (char_length(disliked) <= 2000),
	wanted text
		constraint owner_feedback_wanted_check check (char_length(wanted) <= 2000),
	rating smallint
		constraint owner_feedback_rating_check check (rating between 1 and 5),
	created_at timestamptz not null default now(),
	constraint owner_feedback_not_empty_check check (
		liked is not null
		or disliked is not null
		or wanted is not null
		or rating is not null
	)
);

comment on table public.owner_feedback is
	'Feedback an owner sent from the app''s /feedback page: what they like, what they do not, what they would change or add (free text, 2000 characters each) and an optional 1-5 rating. Written only by the send-feedback Edge Function (service role); read only through get_admin_owner_feedback(). Service role only; deleted by anonymize_deleted_user.';

create index owner_feedback_created_at_idx
	on public.owner_feedback (created_at desc);

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE
-- (default ACLs). Take every privilege back; no policy is created for anon
-- or authenticated, so RLS refuses them as well.
alter table public.owner_feedback enable row level security;
revoke all on table public.owner_feedback from public, anon, authenticated;

create policy service_role_only on public.owner_feedback
	for all to service_role using (true) with check (true);

-- -----------------------------------------------------------------------------
-- 2. The admin reader
-- -----------------------------------------------------------------------------
-- One page of feedback, newest first, each row with the account it came from
-- and that account's first campaign touch. Admin only: it raises 42501 for
-- every caller public.is_admin() does not answer true for, a signed-in owner,
-- the service role and the SQL editor (no auth.uid()) included.
--
-- SECURITY DEFINER because no client role has any privilege on
-- public.owner_feedback or public.signup_attribution. search_path is empty,
-- so every name below is schema-qualified. Every column is table-qualified
-- too: the RETURNS TABLE names (id, created_at, ...) are variables inside
-- the body, and a bare column of the same name would be ambiguous.
--
-- p_limit is clamped to 1..200 and p_offset to 0 or more. total_count is the
-- number of feedback rows in all, on every returned row (a page past the end
-- returns no row, so no count). The users columns are cast, so the result
-- matches RETURNS TABLE whatever text type each column has.
create function public.get_admin_owner_feedback(
	p_limit integer default 100,
	p_offset integer default 0
)
returns table (
	id uuid,
	owner_user_id uuid,
	liked text,
	disliked text,
	wanted text,
	rating smallint,
	created_at timestamptz,
	owner_email text,
	owner_full_name text,
	subscription_status text,
	subscription_plan text,
	trial_ends_at timestamptz,
	signed_up_at timestamptz,
	first_utm_campaign text,
	first_utm_term text,
	first_utm_content text,
	first_utm_source text,
	total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
	if (select public.is_admin()) is not true then
		raise exception 'unauthorized' using errcode = '42501';
	end if;

	return query
	select
		f.id,
		f.owner_user_id,
		f.liked,
		f.disliked,
		f.wanted,
		f.rating,
		f.created_at,
		u.email::text,
		u.full_name::text,
		u.subscription_status::text,
		u.subscription_plan::text,
		u.trial_ends_at::timestamptz,
		u.created_at::timestamptz,
		a.first_utm_campaign,
		a.first_utm_term,
		a.first_utm_content,
		a.first_utm_source,
		count(*) over ()
	from public.owner_feedback as f
	join public.users as u on u.id = f.owner_user_id
	left join public.signup_attribution as a on a.user_id = f.owner_user_id
	order by f.created_at desc, f.id desc
	limit greatest(1, least(coalesce(p_limit, 100), 200))
	offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

comment on function public.get_admin_owner_feedback(integer, integer) is
	'Admin only (raises 42501 unless is_admin()): one page of public.owner_feedback, newest first, with the owner''s email, name, plan, status, trial end and sign-up date, the first campaign touch from public.signup_attribution, and total_count. p_limit is clamped to 1..200.';

-- New functions are EXECUTE TO PUBLIC; the REVOKE is the access control. The
-- grant lets a signed-in session call it; the is_admin() check inside decides.
revoke all on function public.get_admin_owner_feedback(integer, integer) from public, anon, authenticated;
grant execute on function public.get_admin_owner_feedback(integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Account deletion removes the rows
-- -----------------------------------------------------------------------------
-- The body is the one 20261221075836_signup_attribution.sql created, which is
-- production's (md5(prosrc) 65817de1c9274859f55df0da22afb0ef), byte for byte,
-- plus one line after the signup_attribution delete: the departing owner's
-- feedback rows are deleted. With that line md5(prosrc) is
-- 2548d5a89d87f4be803f543207f6d43d (read back from PGlite; verify it after
-- applying). Check production's md5(prosrc) before applying, and start from
-- production's body if it is not the one above.
-- CREATE OR REPLACE with the same signature keeps production's ACL,
-- {postgres=X/postgres,service_role=X/postgres}; the revoke and grant below
-- restate it, and the comment is production's, unchanged.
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

revoke all on function public.anonymize_deleted_user(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_deleted_user(uuid) to service_role;

comment on function public.anonymize_deleted_user(uuid) is
	'GDPR Article 17: anonymizes all PII for a deleted user while preserving financial records. Owner deletion is blocked if active leases or pending payments exist. Called by process_account_deletions cron after 30-day grace period.';
