-- Campaign attribution saved on every email sign-up (pre-campaign fix list
-- P0-4, 2026-12-21).
--
-- WHY. Before the Meta campaign starts, an account must record which ad
-- brought it. Until now the campaign tags of a visit lived in the browser's
-- sessionStorage and reached only the funnel events (analytics_events props);
-- nothing tied a sign-up to a campaign, ad set or ad.
--
-- THE FLOW. The browser keeps a first and a last touch in localStorage for 90
-- days (src/lib/analytics/attribution.ts): the utm_* tags and Meta's fbclid
-- of a tagged link, the landing page's path, the referring site's host and
-- the time. The pricing page's sign-up (the app's only auth.signUp call)
-- sends them as user metadata, `attribution: { first, last }`. The trigger
-- below copies them, clamped, into public.signup_attribution: one row per
-- account, written once, and only when the sign-up carried a touch.
--
-- TRUST. User metadata is whatever the browser sent: anyone can call signUp
-- with any JSON. So the trigger takes only JSON strings, trims and caps each
-- one (200 characters; 500 for fbclid), accepts a timestamp only in ISO form
-- and within a plausible window, and does all of it inside an exception
-- block that swallows every error. A malformed or hostile blob costs the
-- attribution row, never the sign-up. The values are a visitor's claim about
-- where they came from, not verified facts.
--
-- ACCESS. Service role only. RLS is on with no policy for anon or
-- authenticated, and every table privilege is revoked from them (default
-- ACLs grant a new public table to authenticated). The admin views come
-- later, as SECURITY DEFINER readers behind is_admin().
--
-- PRIVACY. No IP address, no user agent, no cookie value. The row is deleted
-- when the account is anonymized (anonymize_deleted_user, below) and
-- cascades with a hard delete of the public.users row. The copy of the blob
-- in auth.users.raw_user_meta_data is NOT removed by either: nothing in
-- this system deletes or edits an auth user (CLAUDE.md, GDPR), and the
-- privacy policy says so.
--
-- NOT COVERED. A Google sign-up carries no metadata from the browser, so it
-- gets no row (follow-up: record it from the first signed-in page load).
--
-- ROLLBACK: supabase/migrations/rollbacks/
-- 20261221075836_signup_attribution.rollback.sql.

-- -----------------------------------------------------------------------------
-- 1. The table
-- -----------------------------------------------------------------------------
create table public.signup_attribution (
	user_id uuid primary key references public.users (id) on delete cascade,
	first_utm_source text
		constraint signup_attribution_first_utm_source_check check (char_length(first_utm_source) <= 200),
	first_utm_medium text
		constraint signup_attribution_first_utm_medium_check check (char_length(first_utm_medium) <= 200),
	first_utm_campaign text
		constraint signup_attribution_first_utm_campaign_check check (char_length(first_utm_campaign) <= 200),
	first_utm_term text
		constraint signup_attribution_first_utm_term_check check (char_length(first_utm_term) <= 200),
	first_utm_content text
		constraint signup_attribution_first_utm_content_check check (char_length(first_utm_content) <= 200),
	first_fbclid text
		constraint signup_attribution_first_fbclid_check check (char_length(first_fbclid) <= 500),
	first_landing_path text
		constraint signup_attribution_first_landing_path_check check (char_length(first_landing_path) <= 200),
	first_referrer_host text
		constraint signup_attribution_first_referrer_host_check check (char_length(first_referrer_host) <= 200),
	first_touch_at timestamptz,
	last_utm_source text
		constraint signup_attribution_last_utm_source_check check (char_length(last_utm_source) <= 200),
	last_utm_medium text
		constraint signup_attribution_last_utm_medium_check check (char_length(last_utm_medium) <= 200),
	last_utm_campaign text
		constraint signup_attribution_last_utm_campaign_check check (char_length(last_utm_campaign) <= 200),
	last_utm_term text
		constraint signup_attribution_last_utm_term_check check (char_length(last_utm_term) <= 200),
	last_utm_content text
		constraint signup_attribution_last_utm_content_check check (char_length(last_utm_content) <= 200),
	last_fbclid text
		constraint signup_attribution_last_fbclid_check check (char_length(last_fbclid) <= 500),
	last_landing_path text
		constraint signup_attribution_last_landing_path_check check (char_length(last_landing_path) <= 200),
	last_referrer_host text
		constraint signup_attribution_last_referrer_host_check check (char_length(last_referrer_host) <= 200),
	last_touch_at timestamptz,
	created_at timestamptz not null default now()
);

comment on table public.signup_attribution is
	'Campaign attribution a sign-up carried: the first and last tagged link (utm_* tags, fbclid, landing path, referring host, time) the browser recorded, as the visitor''s browser reported them. One row per account, written once by the record_signup_attribution trigger on auth.users. Service role only; deleted by anonymize_deleted_user.';

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE
-- (default ACLs). Take every privilege back; no policy is created for anon
-- or authenticated, so RLS refuses them as well.
alter table public.signup_attribution enable row level security;
revoke all on table public.signup_attribution from public, anon, authenticated;

create policy service_role_only on public.signup_attribution
	for all to service_role using (true) with check (true);

-- -----------------------------------------------------------------------------
-- 2. The trigger function
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER because the role that inserts auth.users rows
-- (supabase_auth_admin) has no privilege on public.signup_attribution.
-- search_path is empty, so every name below is schema-qualified.
--
-- The outer block's handler catches everything, the insert's CHECK and
-- foreign-key failures included, and the function returns NEW on every path:
-- this trigger can never abort a sign-up.
create function public.record_signup_attribution()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_attribution jsonb;
	v_first jsonb := '{}'::jsonb;
	v_last jsonb := '{}'::jsonb;
	v_first_at timestamptz;
	v_last_at timestamptz;
	-- What btrim removes: space, tab, line feed, carriage return.
	v_blank constant text := ' ' || chr(9) || chr(10) || chr(13);
	-- An ISO 8601 instant, as Date.prototype.toISOString() prints it (a
	-- numeric offset is accepted too).
	v_iso constant text :=
		'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$';
begin
	begin
		v_attribution := new.raw_user_meta_data -> 'attribution';
		if v_attribution is null or jsonb_typeof(v_attribution) <> 'object' then
			return new;
		end if;
		if jsonb_typeof(v_attribution -> 'first') = 'object' then
			v_first := v_attribution -> 'first';
		end if;
		if jsonb_typeof(v_attribution -> 'last') = 'object' then
			v_last := v_attribution -> 'last';
		end if;

		-- A timestamp is kept only when it is a JSON string in ISO form, casts
		-- (the pattern admits a month 13; the cast does not), and is neither
		-- more than a day ahead of now nor more than 366 days old. Each parse
		-- has its own handler, so a bad date costs that date and nothing else.
		begin
			if jsonb_typeof(v_first -> 'at') = 'string'
				and char_length(v_first ->> 'at') <= 40
				and (v_first ->> 'at') ~ v_iso then
				v_first_at := (v_first ->> 'at')::timestamptz;
				if v_first_at > now() + interval '1 day'
					or v_first_at < now() - interval '366 days' then
					v_first_at := null;
				end if;
			end if;
		exception when others then
			v_first_at := null;
		end;
		begin
			if jsonb_typeof(v_last -> 'at') = 'string'
				and char_length(v_last ->> 'at') <= 40
				and (v_last ->> 'at') ~ v_iso then
				v_last_at := (v_last ->> 'at')::timestamptz;
				if v_last_at > now() + interval '1 day'
					or v_last_at < now() - interval '366 days' then
					v_last_at := null;
				end if;
			end if;
		exception when others then
			v_last_at := null;
		end;

		-- Each value: a JSON string only (never a number, array or object
		-- printed as text), trimmed, cut to its cap, and NULL when empty.
		-- The landing path also loses anything from a "?" or "#" on, so a
		-- query string can never be stored whatever the browser sent.
		-- The row is written only when at least one first or last field is
		-- present, and only when ensure_public_user_trigger has made the
		-- public.users row it references (see the trigger's comment).
		with touches as (
			select
				t.touch_name,
				case when jsonb_typeof(t.touch -> 'utm_source') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'utm_source', v_blank), 200), v_blank), '')
				end as utm_source,
				case when jsonb_typeof(t.touch -> 'utm_medium') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'utm_medium', v_blank), 200), v_blank), '')
				end as utm_medium,
				case when jsonb_typeof(t.touch -> 'utm_campaign') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'utm_campaign', v_blank), 200), v_blank), '')
				end as utm_campaign,
				case when jsonb_typeof(t.touch -> 'utm_term') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'utm_term', v_blank), 200), v_blank), '')
				end as utm_term,
				case when jsonb_typeof(t.touch -> 'utm_content') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'utm_content', v_blank), 200), v_blank), '')
				end as utm_content,
				case when jsonb_typeof(t.touch -> 'fbclid') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'fbclid', v_blank), 500), v_blank), '')
				end as fbclid,
				case when jsonb_typeof(t.touch -> 'landing_path') = 'string' then
					nullif(btrim(left(btrim(split_part(split_part(t.touch ->> 'landing_path', '?', 1), '#', 1), v_blank), 200), v_blank), '')
				end as landing_path,
				case when jsonb_typeof(t.touch -> 'referrer_host') = 'string' then
					nullif(btrim(left(btrim(t.touch ->> 'referrer_host', v_blank), 200), v_blank), '')
				end as referrer_host
			from (values ('first', v_first), ('last', v_last)) as t (touch_name, touch)
		)
		insert into public.signup_attribution (
			user_id,
			first_utm_source, first_utm_medium, first_utm_campaign, first_utm_term, first_utm_content,
			first_fbclid, first_landing_path, first_referrer_host, first_touch_at,
			last_utm_source, last_utm_medium, last_utm_campaign, last_utm_term, last_utm_content,
			last_fbclid, last_landing_path, last_referrer_host, last_touch_at
		)
		select
			new.id,
			f.utm_source, f.utm_medium, f.utm_campaign, f.utm_term, f.utm_content,
			f.fbclid, f.landing_path, f.referrer_host, v_first_at,
			l.utm_source, l.utm_medium, l.utm_campaign, l.utm_term, l.utm_content,
			l.fbclid, l.landing_path, l.referrer_host, v_last_at
		from touches as f
		cross join touches as l
		where f.touch_name = 'first'
			and l.touch_name = 'last'
			and exists (select 1 from public.users as u where u.id = new.id)
			and (
				f.utm_source is not null
				or f.utm_medium is not null
				or f.utm_campaign is not null
				or f.utm_term is not null
				or f.utm_content is not null
				or f.fbclid is not null
				or f.landing_path is not null
				or f.referrer_host is not null
				or l.utm_source is not null
				or l.utm_medium is not null
				or l.utm_campaign is not null
				or l.utm_term is not null
				or l.utm_content is not null
				or l.fbclid is not null
				or l.landing_path is not null
				or l.referrer_host is not null
				or v_first_at is not null
				or v_last_at is not null
			)
		on conflict (user_id) do nothing;
	exception when others then
		-- Swallowed on purpose: attribution is never worth a failed sign-up.
		null;
	end;
	return new;
end;
$function$;

comment on function public.record_signup_attribution() is
	'AFTER INSERT trigger on auth.users: copies raw_user_meta_data->attribution (first and last campaign touch), clamped, into public.signup_attribution. Swallows every error and always returns NEW, so it cannot abort a sign-up.';

-- New functions are EXECUTE TO PUBLIC; the REVOKE is the access control. A
-- trigger needs no EXECUTE grant to fire.
revoke all on function public.record_signup_attribution() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. The trigger
-- -----------------------------------------------------------------------------
-- Postgres fires the triggers of one event on one table in NAME order.
-- Production's other AFTER INSERT trigger on auth.users is
-- ensure_public_user_trigger, which creates the public.users row this
-- table's foreign key needs; "record_signup_attribution_trigger" sorts after
-- it, so that row exists when this one runs. The function still checks for
-- the row and does nothing without it, so a renamed or missing trigger
-- costs the attribution, not the sign-up.
create trigger record_signup_attribution_trigger
after insert on auth.users
for each row execute function public.record_signup_attribution();

-- -----------------------------------------------------------------------------
-- 4. Account deletion removes the row
-- -----------------------------------------------------------------------------
-- The body is production's (pg_get_functiondef, read 2026-12-21, md5(prosrc)
-- 6d41905775f2ed5c762108ece25311bc) byte for byte, plus one line after the
-- analytics_events update: the departing owner's attribution row is deleted.
-- With that line md5(prosrc) is 65817de1c9274859f55df0da22afb0ef (read back
-- from a local Postgres; verify it after applying).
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
