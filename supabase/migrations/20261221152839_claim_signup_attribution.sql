-- Campaign attribution for accounts created with Google (pre-campaign fix
-- list P0-4 follow-up, 2026-12-21).
--
-- WHY. 20261221075836_signup_attribution.sql saves the campaign record a
-- sign-up carries in its user metadata. Only the pricing page's email
-- sign-up carries any: an account created through Google sign-in arrives
-- with whatever Google sent, so it gets no row. 7 of production's 13
-- accounts are Google accounts.
--
-- THE FLOW. On the first signed-in page load of a new account, the owner
-- shell (src/components/analytics/signup-attribution-claim.tsx) hands the
-- browser's campaign record to claim_signup_attribution(), which writes the
-- same row the trigger would have written: one per account, written once.
--
-- ONE WRITER. The clamp-and-insert logic moves, unchanged, out of the
-- trigger function into write_signup_attribution(uuid, jsonb), which both
-- the trigger and the claim call. It is internal: no client role may
-- execute it, and it trusts the account id it is given.
--
-- TRUST. The claim's JSON is whatever the browser sent, exactly as the
-- sign-up's metadata is, and passes through the same clamps. The claim adds
-- its own bounds: the account is the caller's own ((select auth.uid())), it
-- was created within the last hour, it has no row yet, and the JSON is at
-- most 8000 bytes. Outside them it answers false; it never raises to the
-- caller, whatever it is handed. An email sign-up already has its row, so
-- its claim answers false.
--
-- PRIVACY. As before: no IP address, no user agent, no cookie value. A
-- claimed record is stored in public.signup_attribution only (deleted by
-- anonymize_deleted_user and with the public.users row); unlike a sign-up's
-- metadata, no copy of it lands in auth.users.
--
-- ROLLBACK: supabase/migrations/rollbacks/
-- 20261221152839_claim_signup_attribution.rollback.sql.

-- -----------------------------------------------------------------------------
-- 1. The writer both paths share
-- -----------------------------------------------------------------------------
-- The body of record_signup_attribution() as 20261221075836 created it, with
-- three changes and no other: the blob is the p_attribution argument instead
-- of new.raw_user_meta_data -> 'attribution'; the account is p_user_id
-- instead of new.id; and it returns whether a row was written instead of
-- NEW. The trigger's outer handler stays in the trigger, so this function
-- can raise (a CHECK or foreign-key failure, a broken table) and each caller
-- decides what that costs: the trigger swallows it, the claim answers false.
--
-- SECURITY DEFINER because neither supabase_auth_admin (the trigger's
-- caller) nor authenticated (the claim's) has any privilege on
-- public.signup_attribution. search_path is empty, so every name below is
-- schema-qualified.
create function public.write_signup_attribution(p_user_id uuid, p_attribution jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_rows integer;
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
	if p_attribution is null or jsonb_typeof(p_attribution) <> 'object' then
		return false;
	end if;
	if jsonb_typeof(p_attribution -> 'first') = 'object' then
		v_first := p_attribution -> 'first';
	end if;
	if jsonb_typeof(p_attribution -> 'last') = 'object' then
		v_last := p_attribution -> 'last';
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
	-- present, and only when the public.users row it references exists.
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
		p_user_id,
		f.utm_source, f.utm_medium, f.utm_campaign, f.utm_term, f.utm_content,
		f.fbclid, f.landing_path, f.referrer_host, v_first_at,
		l.utm_source, l.utm_medium, l.utm_campaign, l.utm_term, l.utm_content,
		l.fbclid, l.landing_path, l.referrer_host, v_last_at
	from touches as f
	cross join touches as l
	where f.touch_name = 'first'
		and l.touch_name = 'last'
		and exists (select 1 from public.users as u where u.id = p_user_id)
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
	get diagnostics v_rows = row_count;
	return v_rows > 0;
end;
$function$;

comment on function public.write_signup_attribution(uuid, jsonb) is
	'Internal: clamps a campaign attribution blob (first and last touch) and inserts it as the account''s public.signup_attribution row; true when a row was written, false when the blob is empty, the public.users row is missing or a row already exists. Trusts p_user_id. Called by record_signup_attribution() and claim_signup_attribution() only; no client role may execute it.';

-- New functions are EXECUTE TO PUBLIC; the REVOKE is the access control, and
-- nothing is granted back. Both callers are SECURITY DEFINER functions owned
-- by this function's owner, which needs no grant.
revoke all on function public.write_signup_attribution(uuid, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. The trigger function calls the writer
-- -----------------------------------------------------------------------------
-- The same contract as before: the handler catches everything the writer
-- raises, and the function returns NEW on every path, so this trigger can
-- never abort a sign-up. CREATE OR REPLACE with the same signature keeps
-- the trigger and the function's ACL; the revoke restates it.
create or replace function public.record_signup_attribution()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
	begin
		perform public.write_signup_attribution(
			new.id,
			new.raw_user_meta_data -> 'attribution'
		);
	exception when others then
		-- Swallowed on purpose: attribution is never worth a failed sign-up.
		null;
	end;
	return new;
end;
$function$;

comment on function public.record_signup_attribution() is
	'AFTER INSERT trigger on auth.users: hands raw_user_meta_data->attribution (first and last campaign touch) to write_signup_attribution(), which copies it, clamped, into public.signup_attribution. Swallows every error and always returns NEW, so it cannot abort a sign-up.';

revoke all on function public.record_signup_attribution() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. The claim, for an account whose sign-up carried no record
-- -----------------------------------------------------------------------------
-- Granted to authenticated, so it checks everything itself:
--   - the account is the caller's, from (select auth.uid()); there is no
--     account argument to lie in;
--   - the JSON is at most 8000 bytes as text (a full record is under 3000);
--   - the account was created within the last hour: a claim belongs to the
--     first signed-in page load, not to an account years old;
--   - the account has no row yet (the writer's ON CONFLICT DO NOTHING holds
--     the same rule against a concurrent claim).
-- Every statement sits inside the handler, so nothing the caller sends, and
-- nothing that fails below, reaches it as an error: the answer is false.
create function public.claim_signup_attribution(p_attribution jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_user_id uuid;
	v_created_at timestamptz;
begin
	begin
		v_user_id := (select auth.uid());
		if v_user_id is null then
			return false;
		end if;
		if p_attribution is null or octet_length(p_attribution::text) > 8000 then
			return false;
		end if;
		select u.created_at into v_created_at
		from auth.users as u
		where u.id = v_user_id;
		if v_created_at is null or v_created_at < now() - interval '1 hour' then
			return false;
		end if;
		if exists (
			select 1 from public.signup_attribution as a where a.user_id = v_user_id
		) then
			return false;
		end if;
		return public.write_signup_attribution(v_user_id, p_attribution);
	exception when others then
		return false;
	end;
end;
$function$;

comment on function public.claim_signup_attribution(jsonb) is
	'Saves the caller''s campaign attribution (first and last touch, as the browser recorded them) as their public.signup_attribution row, for an account whose sign-up carried none (Google sign-in). Acts only for (select auth.uid()), within an hour of the account''s creation, once, on at most 8000 bytes of JSON; false otherwise. Never raises.';

revoke all on function public.claim_signup_attribution(jsonb) from public, anon, authenticated;
grant execute on function public.claim_signup_attribution(jsonb) to authenticated;
