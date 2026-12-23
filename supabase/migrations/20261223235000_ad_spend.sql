-- Ad spend (phase 66.8, plan 05, CAMP-03): what each ad cost each day, from
-- Meta's CSV export, and the campaign results with that cost beside them.
--
-- GRAIN. One row per day, campaign, ad set and ad, in US dollars. A day with no
-- spend has no row. Days are the ad account's own.
-- IMPORT. import_ad_spend replaces every saved day in the file's range, so
-- importing a file again never counts a day twice, and a renamed ad does not
-- stay under its old name. Rows the file repeats are added together.
-- MATCHING is by name, which is what the ads' links carry. The names are kept
-- as Meta wrote them; get_admin_campaign_results treats "+" as a space.
--
-- ACCESS. The table is service role only. Both functions are SECURITY DEFINER
-- and refuse everyone is_admin() does not answer true for first.
--
-- get_admin_campaign_results is replaced, not changed in meaning: it gains
-- `spend` on each row and `spend_through`, the last day imported.
--
-- ROLLBACK: rollbacks/<version>_ad_spend.rollback.sql.

create table public.ad_spend (
	day date not null,
	campaign text not null
		constraint ad_spend_campaign_check check (campaign = btrim(campaign) and length(campaign) between 1 and 400),
	ad_set text not null
		constraint ad_spend_ad_set_check check (ad_set = btrim(ad_set) and length(ad_set) between 1 and 400),
	ad text not null
		constraint ad_spend_ad_check check (ad = btrim(ad) and length(ad) between 1 and 400),
	amount numeric(10, 2) not null
		constraint ad_spend_amount_check check (amount > 0),
	created_at timestamptz not null default now(),
	primary key (day, campaign, ad_set, ad)
);

comment on table public.ad_spend is
	'What each ad cost each day, in US dollars, from the ad platform''s export. Written only by import_ad_spend, which replaces the days it is given. Service role only.';

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE.
alter table public.ad_spend enable row level security;
revoke all on table public.ad_spend from public, anon, authenticated;

create policy service_role_only on public.ad_spend
	for all to service_role using (true) with check (true);

create function public.import_ad_spend(p_from date, p_to date, p_rows jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
	v_saved integer;
begin
	if (select public.is_admin()) is not true then
		raise exception 'unauthorized' using errcode = '42501';
	end if;

	if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then
		raise exception 'The file must cover between 1 and 401 days.' using errcode = '22023';
	end if;
	if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
		raise exception 'The file must have between 1 and 5,000 rows.' using errcode = '22023';
	end if;
	if exists (
		select 1
		from jsonb_to_recordset(p_rows) as r(day date, amount numeric)
		where r.day is null or r.day not between p_from and p_to
			or r.amount is null or r.amount < 0
	) then
		raise exception 'A row has a day outside the file or no valid amount.' using errcode = '22023';
	end if;

	-- One import at a time: two at once could each keep the other's days.
	lock table public.ad_spend in share row exclusive mode;

	delete from public.ad_spend as s where s.day between p_from and p_to;

	insert into public.ad_spend (day, campaign, ad_set, ad, amount)
	select r.day, btrim(r.campaign), btrim(r.ad_set), btrim(r.ad), round(sum(r.amount), 2)
	from jsonb_to_recordset(p_rows)
		as r(day date, campaign text, ad_set text, ad text, amount numeric)
	group by 1, 2, 3, 4
	having round(sum(r.amount), 2) > 0;

	get diagnostics v_saved = row_count;
	return v_saved;
end;
$function$;

comment on function public.import_ad_spend(date, date, jsonb) is
	'Admin only (raises 42501 unless is_admin()): replaces the saved ad spend from p_from to p_to with p_rows, an array of {day, campaign, ad_set, ad, amount}. Returns how many rows were saved.';

revoke all on function public.import_ad_spend(date, date, jsonb) from public, anon, authenticated;
grant execute on function public.import_ad_spend(date, date, jsonb) to authenticated;

create or replace function public.get_admin_campaign_results(p_weeks integer default 12)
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
			false as confirmed, false as activated, false as paid, 0::numeric as revenue,
			0::numeric as spend
		from visits as v
		union all
		select p.campaign, p.ad_set, p.ad, null, p.id,
			p.confirmed, p.activated, p.paid, p.revenue, 0
		from people as p
		union all
		select left(s.campaign, 120), left(s.ad_set, 120), left(s.ad, 120), null, null,
			false, false, false, 0, s.amount
		from public.ad_spend as s
		where s.day >= v_first_week::date
	),
	-- A "+" in a link reads as a space, so names match with one for the other.
	keyed as (
		select
			t.*,
			btrim(regexp_replace(t.campaign, '[+[:space:]]+', ' ', 'g')) as campaign_key,
			btrim(regexp_replace(t.ad_set, '[+[:space:]]+', ' ', 'g')) as ad_set_key,
			btrim(regexp_replace(t.ad, '[+[:space:]]+', ' ', 'g')) as ad_key
		from tagged as t
	),
	counted as (
		select
			t.campaign_key, t.ad_set_key, t.ad_key,
			-- The longest spelling is the one with its "+" still there.
			(array_agg(t.campaign order by length(t.campaign) desc, t.campaign))[1] as campaign,
			(array_agg(t.ad_set order by length(t.ad_set) desc, t.ad_set))[1] as ad_set,
			(array_agg(t.ad order by length(t.ad) desc, t.ad))[1] as ad,
			count(distinct t.visit) as visits,
			count(t.person) as signups,
			count(*) filter (where t.confirmed) as confirmed,
			count(*) filter (where t.activated) as activated,
			count(*) filter (where t.paid) as paid,
			coalesce(sum(t.revenue), 0) as revenue,
			coalesce(sum(t.spend), 0) as spend
		from keyed as t
		group by grouping sets (
			(),
			(t.campaign_key),
			(t.campaign_key, t.ad_set_key),
			(t.campaign_key, t.ad_set_key, t.ad_key)
		)
	),
	listed as (
		select
			c.*,
			row_number() over (
				order by
					c.campaign_key is not null,
					c.campaign_signups desc, c.campaign_visits desc, c.campaign_key,
					c.ad_set_key is not null,
					c.ad_set_signups desc, c.ad_set_visits desc, c.ad_set_key,
					c.ad_key is not null,
					c.signups desc, c.visits desc, c.ad_key
			) as position
		from (
			select
				n.*,
				max(n.signups) over (partition by n.campaign_key) as campaign_signups,
				max(n.visits) over (partition by n.campaign_key) as campaign_visits,
				max(n.signups) over (partition by n.campaign_key, n.ad_set_key) as ad_set_signups,
				max(n.visits) over (partition by n.campaign_key, n.ad_set_key) as ad_set_visits
			from counted as n
			-- Sign-ups no link brought have no ad set or ad to break down by.
			where (n.campaign_key = '' and n.ad_set_key = '' and coalesce(n.ad_key, '') = '') is not true
		) as c
	)
	select jsonb_build_object(
		'row_count', (select count(*) from listed),
		'spend_through', (select max(s.day) from public.ad_spend as s),
		'rows', (
			select coalesce(
				jsonb_agg(
					jsonb_build_object(
						'campaign', case when l.campaign_key is not null then l.campaign end,
						'ad_set', case when l.ad_set_key is not null then l.ad_set end,
						'ad', case when l.ad_key is not null then l.ad end,
						'visits', l.visits,
						'signups', l.signups,
						'confirmed', l.confirmed,
						'activated', l.activated,
						'paid', l.paid,
						'revenue', l.revenue,
						'spend', l.spend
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
	'Admin only (raises 42501 unless is_admin()): visits, sign-ups, confirmed, activated, paid, revenue and ad spend by first-touch campaign, ad set and ad, and weekly sign-up cohorts. p_weeks is clamped to 1..24 and includes this week (Monday start, Central time).';
