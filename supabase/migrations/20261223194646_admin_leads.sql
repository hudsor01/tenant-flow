-- Admin sign-ups page (phase 66.8, plan 03, CAMP-01): what became of each
-- account, and which campaign first brought it.
--
-- One call returns a JSON object:
--   total      sign-ups matching the filter
--   campaigns  every first-touch campaign with its count, for the filter
--   leads      one page, newest first, each with its steps, payments and
--              recorded actions for the timeline
--
-- FILTER. p_campaign null is everyone; '' is the accounts with no campaign.
-- LEFT OUT. Admins and @tenantflow.app accounts (the synthetic test owners).
-- STEPS. Inactive and ended records still count: the owner did the step.
-- Activated is a property plus a lease; a lease with rent tracking has both.
-- MONEY. Dollars, less the sales tax in them, before refunds.
-- EVENTS. Only those recorded while the account was signed in carry its id,
-- the newest 50 each. They are deleted after 180 days.
--
-- ACCESS. SECURITY DEFINER over auth.users and two service-role-only tables,
-- so it refuses everyone is_admin() does not answer true for before it reads.
--
-- ROLLBACK: rollbacks/<version>_admin_leads.rollback.sql.

create function public.get_admin_leads(
	p_campaign text default null,
	p_limit integer default 25,
	p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
	v_result jsonb;
begin
	if (select public.is_admin()) is not true then
		raise exception 'unauthorized' using errcode = '42501';
	end if;

	with signups as (
		select u.id, u.created_at, coalesce(a.first_utm_campaign, '') as campaign
		from public.users as u
		left join public.signup_attribution as a on a.user_id = u.id
		where u.is_admin is not true
			and u.email not ilike '%@tenantflow.app'
	),
	matching as (
		select s.id, s.created_at
		from signups as s
		where p_campaign is null or s.campaign = p_campaign
	),
	page as (
		select m.id, m.created_at
		from matching as m
		order by m.created_at desc, m.id desc
		limit greatest(1, least(coalesce(p_limit, 25), 100))
		offset greatest(coalesce(p_offset, 0), 0)
	)
	select jsonb_build_object(
		'total', (select count(*) from matching),
		'campaigns', (
			select coalesce(
				jsonb_agg(
					jsonb_build_object('name', c.campaign, 'signups', c.signups)
					order by c.signups desc, c.campaign
				),
				'[]'::jsonb
			)
			from (
				select s.campaign, count(*) as signups
				from signups as s
				group by s.campaign
			) as c
		),
		'leads', (
			select coalesce(
				jsonb_agg(
					jsonb_build_object(
						'user_id', u.id,
						'email', u.email,
						'full_name', u.full_name,
						'signed_up_at', u.created_at,
						'email_confirmed_at', au.email_confirmed_at,
						'subscription_status', u.subscription_status,
						'subscription_plan', u.subscription_plan,
						'trial_ends_at', u.trial_ends_at,
						'first_utm_source', a.first_utm_source,
						'first_utm_campaign', a.first_utm_campaign,
						'first_utm_term', a.first_utm_term,
						'first_utm_content', a.first_utm_content,
						'first_touch_at', a.first_touch_at,
						'last_utm_source', a.last_utm_source,
						'last_utm_campaign', a.last_utm_campaign,
						'last_utm_term', a.last_utm_term,
						'last_utm_content', a.last_utm_content,
						'last_touch_at', a.last_touch_at,
						'first_property_at', step.first_property_at,
						'first_unit_at', step.first_unit_at,
						'first_lease_at', step.first_lease_at,
						'rent_tracking', step.rent_tracking,
						'payments', (
							select coalesce(
								jsonb_agg(
									jsonb_build_object('at', p.paid_at, 'amount', p.amount - p.tax_amount)
									order by p.paid_at
								),
								'[]'::jsonb
							)
							from public.subscription_payments as p
							where p.user_id = u.id
						),
						'events', (
							select coalesce(
								jsonb_agg(
									jsonb_build_object('at', e.created_at, 'name', e.name, 'path', e.path)
									order by e.created_at
								),
								'[]'::jsonb
							)
							from (
								select ev.created_at, ev.name, ev.path
								from public.analytics_events as ev
								where ev.user_id = u.id
								order by ev.created_at desc
								limit 50
							) as e
						)
					)
					order by page.created_at desc, page.id desc
				),
				'[]'::jsonb
			)
			from page
			join public.users as u on u.id = page.id
			left join auth.users as au on au.id = u.id
			left join public.signup_attribution as a on a.user_id = u.id
			cross join lateral (
				select
					(select min(pr.created_at) from public.properties as pr where pr.owner_user_id = u.id) as first_property_at,
					(select min(un.created_at) from public.units as un where un.owner_user_id = u.id) as first_unit_at,
					(select min(l.created_at) from public.leases as l where l.owner_user_id = u.id) as first_lease_at,
					exists (
						select 1 from public.leases as l
						where l.owner_user_id = u.id and l.ledger_start_date is not null
					) as rent_tracking
			) as step
		)
	)
	into v_result;

	return v_result;
end;
$function$;

comment on function public.get_admin_leads(text, integer, integer) is
	'Admin only (raises 42501 unless is_admin()): one page of sign-ups, newest first, with first and last campaign touch, activation steps, subscription, payments and recorded actions, plus the campaign list and total. p_campaign null is all, empty string is no campaign; p_limit is clamped to 1..100.';

-- New functions are EXECUTE TO PUBLIC; the REVOKE is the access control. The
-- grant lets a signed-in session call it; the is_admin() check inside decides.
revoke all on function public.get_admin_leads(text, integer, integer) from public, anon, authenticated;
grant execute on function public.get_admin_leads(text, integer, integer) to authenticated;
