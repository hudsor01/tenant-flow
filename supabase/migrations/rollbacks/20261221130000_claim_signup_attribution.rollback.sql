-- Rollback of 20261221130000_claim_signup_attribution.sql: the database as
-- 20261221120000_signup_attribution.sql left it.
--
-- Deploy order does not matter for the app: the owner shell's claim is one
-- request whose failure is logged and never shown, so with the function gone
-- a Google sign-up simply saves no campaign record again. Rows already
-- claimed stay in public.signup_attribution.
--
-- record_signup_attribution() goes back first, so the trigger never calls a
-- dropped function: its body is 20261221120000's, verbatim. The signature is
-- unchanged, so CREATE OR REPLACE keeps the trigger and the ACL; the comment
-- is restated because the migration changed it.

create or replace function public.record_signup_attribution()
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

revoke all on function public.record_signup_attribution() from public, anon, authenticated;

drop function if exists public.claim_signup_attribution(jsonb);
drop function if exists public.write_signup_attribution(uuid, jsonb);
