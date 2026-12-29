-- Rolls back landing_left_event. NOT VALID keeps the rows already recorded
-- (cleanup_analytics_events deletes them after 180 days) and still refuses new
-- ones. Take the site's sender out first, or its events are rejected.

alter table public.analytics_events
	drop constraint analytics_events_name_check;

alter table public.analytics_events
	add constraint analytics_events_name_check check (
		name in (
			'cta_start_free',
			'signup_started',
			'signup_completed',
			'checkout_started',
			'checkout_completed',
			'cta_contact',
			'compare_card_click',
			'resource_open',
			'support_email_click',
			'faq_open',
			'resource_print',
			'contact_submitted',
			'contact_failed',
			'newsletter_subscribed',
			'application_link_created',
			'campaign_visit',
			'signup_email_typed',
			'signup_password_typed',
			'signup_refused',
			'signup_submitted',
			'signup_failed',
			'signup_closed'
		)
	) not valid;
