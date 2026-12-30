-- Where campaign visits stop (phase 66.8, CAMP-05 and CAMP-06): how far each
-- got in the sign-up form, what refused the ones that did not finish, and how
-- each landing page was left. The events are already recorded; this only
-- counts them, for the admin's campaigns page.
--
-- A visit belongs to the first campaign link it arrived by. The form steps of
-- every other visit are counted together under a null campaign, with no visit
-- total, because only arrivals by a campaign link are recorded.
--
-- Event values come from visitors' browsers, so a number is read only when it
-- is one. Admin and TenantFlow test accounts are left out, as in
-- get_admin_campaign_results.

create or replace function public.get_admin_campaign_steps(p_weeks integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
	v_from timestamptz;
	v_result jsonb;
begin
	if (select public.is_admin()) is not true then
		raise exception 'unauthorized' using errcode = '42501';
	end if;

	v_from := (
		date_trunc('week', now() at time zone 'America/Chicago')
		- make_interval(weeks => greatest(1, least(coalesce(p_weeks, 12), 24)) - 1)
	) at time zone 'America/Chicago';

	with events as (
		select
			e.id, e.name, e.props, e.path, e.created_at, e.visit_id,
			coalesce(e.visit_id::text, 'event-' || e.id::text) as visit,
			coalesce(left(e.props ->> 'utm_campaign', 120), '') as campaign,
			-- A "+" in a link reads as a space, so names match with one for the other.
			btrim(regexp_replace(
				coalesce(left(e.props ->> 'utm_campaign', 120), ''), '[+[:space:]]+', ' ', 'g'
			)) as campaign_key
		from public.analytics_events as e
		where e.created_at >= v_from
			and e.name in (
				'campaign_visit', 'landing_left', 'signup_started', 'signup_email_typed',
				'signup_password_typed', 'signup_refused', 'signup_submitted',
				'signup_failed', 'signup_completed'
			)
			and not exists (
				select 1 from public.users as u
				where u.id = e.user_id
					and (u.is_admin is true or u.email ilike '%@tenantflow.app')
			)
	),
	arrivals as (
		select distinct on (e.visit) e.visit, e.campaign, e.campaign_key
		from events as e
		where e.name = 'campaign_visit'
		order by e.visit, e.created_at, e.id
	),
	-- The furthest step each visit reached. A browser that blocks storage has no
	-- visit id, so its steps cannot be put together and are left out.
	reached as (
		select
			e.visit,
			max(case e.name
				when 'signup_completed' then 5
				when 'signup_submitted' then 4
				when 'signup_failed' then 4
				when 'signup_password_typed' then 3
				when 'signup_email_typed' then 2
				else 1
			end) as step
		from events as e
		where e.name like 'signup\_%' and e.visit_id is not null
		group by e.visit
	),
	steps as (
		select
			a.campaign_key,
			(array_agg(a.campaign order by length(a.campaign) desc, a.campaign))[1] as campaign,
			count(a.visit) as visits,
			count(*) filter (where r.step >= 1) as opened,
			count(*) filter (where r.step >= 2) as email,
			count(*) filter (where r.step >= 3) as password,
			count(*) filter (where r.step >= 4) as sent,
			count(*) filter (where r.step >= 5) as completed
		from arrivals as a
		full join reached as r on r.visit = a.visit
		group by a.campaign_key
	),
	stops as (
		select
			s.kind,
			s.reason,
			count(distinct s.visit) as visits
		from (
			select
				e.visit,
				'refused' as kind,
				-- The rule's name until 2026-12-29.
				case when part.name = '12 characters' then 'Password length' else part.name end as reason
			from events as e
			cross join lateral unnest(string_to_array(left(e.props ->> 'missing', 120), ',')) as part(name)
			where e.name = 'signup_refused' and part.name <> ''
			union all
			select e.visit, 'failed', coalesce(left(e.props ->> 'reason', 60), 'unknown')
			from events as e
			where e.name = 'signup_failed'
		) as s
		where not exists (
			select 1 from reached as r where r.visit = s.visit and r.step = 5
		)
		group by s.kind, s.reason
	),
	landings as (
		select
			e.campaign_key,
			(array_agg(e.campaign order by length(e.campaign) desc, e.campaign))[1] as campaign,
			coalesce(left(e.path, 200), '') as path,
			count(*) as visits,
			count(*) filter (where e.props ->> 'next' <> 'none') as moved_on,
			round((percentile_cont(0.5) within group (
				order by case when jsonb_typeof(e.props -> 'seconds') = 'number'
					then (e.props ->> 'seconds')::double precision end
			))::numeric) as seconds,
			round((percentile_cont(0.5) within group (
				order by case when jsonb_typeof(e.props -> 'scrolled') = 'number'
					then (e.props ->> 'scrolled')::double precision end
			))::numeric) as scrolled
		from events as e
		where e.name = 'landing_left'
		group by e.campaign_key, coalesce(left(e.path, 200), '')
	)
	select jsonb_build_object(
		'steps', (
			select coalesce(jsonb_agg(
				jsonb_build_object(
					'campaign', l.campaign,
					'visits', l.visits,
					'opened', l.opened,
					'email', l.email,
					'password', l.password,
					'sent', l.sent,
					'completed', l.completed
				)
				order by l.campaign_key is null, l.visits desc, l.campaign_key
			), '[]'::jsonb)
			from (
				select s.* from steps as s
				order by s.campaign_key is not null, s.visits desc, s.campaign_key
				limit 101
			) as l
		),
		'stops', (
			select coalesce(jsonb_agg(
				jsonb_build_object('kind', l.kind, 'reason', l.reason, 'visits', l.visits)
				order by l.visits desc, l.kind desc, l.reason
			), '[]'::jsonb)
			from (
				select s.* from stops as s order by s.visits desc, s.kind desc, s.reason limit 20
			) as l
		),
		'landings', (
			select coalesce(jsonb_agg(
				jsonb_build_object(
					'campaign', l.campaign,
					'path', l.path,
					'visits', l.visits,
					'moved_on', l.moved_on,
					'seconds', l.seconds,
					'scrolled', l.scrolled
				)
				order by l.visits desc, l.campaign_key, l.path
			), '[]'::jsonb)
			from (
				select s.* from landings as s order by s.visits desc, s.campaign_key, s.path limit 100
			) as l
		)
	)
	into v_result;

	return v_result;
end;
$function$;

revoke all on function public.get_admin_campaign_steps(integer) from public, anon, authenticated;
grant execute on function public.get_admin_campaign_steps(integer) to authenticated;
