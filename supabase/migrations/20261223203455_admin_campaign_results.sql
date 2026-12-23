-- Admin campaign results (phase 66.8, plan 04, CAMP-02): how far each
-- campaign, ad set and ad brought people, and how each week's sign-ups did.
--
-- One call returns a JSON object:
--   rows       one per campaign, ad set and ad, plus one for everything
--   row_count  how many rows there are; `rows` holds at most 500
--   cohorts    one per week of the window, newest first, empty weeks included
--
-- WINDOW. p_weeks weeks, this one included. Weeks start on Monday, Central
-- time. At most 24, inside the 180 days that visits are kept.
-- LEVELS. A null ad set or ad marks a total; '' is a link without that tag. A
-- total is counted afresh, since one visit can arrive by two ads.
-- VISITS are distinct visits by a tagged link, dated by arrival and grouped by
-- the tags they arrived with. Sign-ups are grouped by first touch and dated by
-- sign-up. Visits have no account, so the two are not matched to each other.
-- An event keeps 120 characters of a tag and a sign-up 200: both are cut to
-- 120 so a long name is one row.
-- LEFT OUT. Admins and @tenantflow.app accounts, and visits made as them.
-- ACTIVATED is a property plus a lease, or a lease with rent tracking. PAID is
-- a recorded payment, not a status. REVENUE is dollars less sales tax, before
-- refunds. All of them are as of now, whatever the window.
-- TRIAL_OVER is the base for trial-to-paid: the trial ended, or they paid.
--
-- ACCESS. SECURITY DEFINER over auth.users and service-role-only tables, so it
-- refuses everyone is_admin() does not answer true for before it reads.
--
-- ROLLBACK: rollbacks/<version>_admin_campaign_results.rollback.sql.

create function public.get_admin_campaign_results(p_weeks integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
	v_this_week timestamp;
	v_first_week timestamp;
	v_from timestamptz;
	v_result jsonb;
begin
	if (select public.is_admin()) is not true then
		raise exception 'unauthorized' using errcode = '42501';
	end if;

	v_this_week := date_trunc('week', now() at time zone 'America/Chicago');
	v_first_week := v_this_week
		- make_interval(weeks => greatest(1, least(coalesce(p_weeks, 12), 24)) - 1);
	v_from := v_first_week at time zone 'America/Chicago';

	with people as (
		select
			u.id,
			date_trunc('week', u.created_at at time zone 'America/Chicago') as week,
			coalesce(left(a.first_utm_campaign, 120), '') as campaign,
			coalesce(left(a.first_utm_term, 120), '') as ad_set,
			coalesce(left(a.first_utm_content, 120), '') as ad,
			au.email_confirmed_at is not null as confirmed,
			(
				exists (select 1 from public.properties as pr where pr.owner_user_id = u.id)
				and exists (select 1 from public.leases as l where l.owner_user_id = u.id)
			) or exists (
				select 1 from public.leases as l
				where l.owner_user_id = u.id and l.ledger_start_date is not null
			) as activated,
			pay.revenue is not null as paid,
			coalesce(pay.revenue, 0) as revenue,
			pay.revenue is not null or coalesce(u.trial_ends_at <= now(), false) as trial_over
		from public.users as u
		left join auth.users as au on au.id = u.id
		left join public.signup_attribution as a on a.user_id = u.id
		left join lateral (
			select sum(p.amount - p.tax_amount) as revenue
			from public.subscription_payments as p
			where p.user_id = u.id
		) as pay on true
		where u.created_at >= v_from
			and u.is_admin is not true
			and u.email not ilike '%@tenantflow.app'
	),
	visits as (
		select
			coalesce(e.visit_id::text, 'event-' || e.id::text) as visit,
			coalesce(left(e.props ->> 'utm_campaign', 120), '') as campaign,
			coalesce(left(e.props ->> 'utm_term', 120), '') as ad_set,
			coalesce(left(e.props ->> 'utm_content', 120), '') as ad
		from public.analytics_events as e
		where e.name = 'campaign_visit'
			and e.created_at >= v_from
			and not exists (
				select 1 from public.users as u
				where u.id = e.user_id
					and (u.is_admin is true or u.email ilike '%@tenantflow.app')
			)
	),
	tagged as (
		select v.campaign, v.ad_set, v.ad, v.visit, null::uuid as person,
			false as confirmed, false as activated, false as paid, 0::numeric as revenue
		from visits as v
		union all
		select p.campaign, p.ad_set, p.ad, null, p.id,
			p.confirmed, p.activated, p.paid, p.revenue
		from people as p
	),
	counted as (
		select
			t.campaign, t.ad_set, t.ad,
			count(distinct t.visit) as visits,
			count(t.person) as signups,
			count(*) filter (where t.confirmed) as confirmed,
			count(*) filter (where t.activated) as activated,
			count(*) filter (where t.paid) as paid,
			coalesce(sum(t.revenue), 0) as revenue
		from tagged as t
		group by grouping sets ((), (t.campaign), (t.campaign, t.ad_set), (t.campaign, t.ad_set, t.ad))
	),
	listed as (
		select
			c.*,
			row_number() over (
				order by
					c.campaign is not null,
					c.campaign_signups desc, c.campaign_visits desc, c.campaign,
					c.ad_set is not null,
					c.ad_set_signups desc, c.ad_set_visits desc, c.ad_set,
					c.ad is not null,
					c.signups desc, c.visits desc, c.ad
			) as position
		from (
			select
				n.*,
				max(n.signups) over (partition by n.campaign) as campaign_signups,
				max(n.visits) over (partition by n.campaign) as campaign_visits,
				max(n.signups) over (partition by n.campaign, n.ad_set) as ad_set_signups,
				max(n.visits) over (partition by n.campaign, n.ad_set) as ad_set_visits
			from counted as n
			-- Sign-ups no link brought have no ad set or ad to break down by.
			where (n.campaign = '' and n.ad_set = '' and coalesce(n.ad, '') = '') is not true
		) as c
	)
	select jsonb_build_object(
		'row_count', (select count(*) from listed),
		'rows', (
			select coalesce(
				jsonb_agg(
					jsonb_build_object(
						'campaign', l.campaign,
						'ad_set', l.ad_set,
						'ad', l.ad,
						'visits', l.visits,
						'signups', l.signups,
						'confirmed', l.confirmed,
						'activated', l.activated,
						'paid', l.paid,
						'revenue', l.revenue
					)
					order by l.position
				),
				'[]'::jsonb
			)
			from listed as l
			where l.position <= 500
		),
		'cohorts', (
			select jsonb_agg(
				jsonb_build_object(
					'week', to_char(c.week, 'YYYY-MM-DD'),
					'signups', c.signups,
					'confirmed', c.confirmed,
					'activated', c.activated,
					'trial_over', c.trial_over,
					'paid', c.paid,
					'revenue', c.revenue
				)
				order by c.week desc
			)
			from (
				select
					w.week,
					count(p.id) as signups,
					count(*) filter (where p.confirmed) as confirmed,
					count(*) filter (where p.activated) as activated,
					count(*) filter (where p.trial_over) as trial_over,
					count(*) filter (where p.paid) as paid,
					coalesce(sum(p.revenue), 0) as revenue
				from generate_series(v_first_week, v_this_week, interval '1 week') as w(week)
				left join people as p on p.week = w.week
				group by w.week
			) as c
		)
	)
	into v_result;

	return v_result;
end;
$function$;

comment on function public.get_admin_campaign_results(integer) is
	'Admin only (raises 42501 unless is_admin()): visits, sign-ups, confirmed, activated, paid and revenue by first-touch campaign, ad set and ad, and weekly sign-up cohorts. p_weeks is clamped to 1..24 and includes this week (Monday start, Central time).';

-- New functions are EXECUTE TO PUBLIC; the REVOKE is the access control. The
-- grant lets a signed-in session call it; the is_admin() check inside decides.
revoke all on function public.get_admin_campaign_results(integer) from public, anon, authenticated;
grant execute on function public.get_admin_campaign_results(integer) to authenticated;
