-- Steps inside the sign-up form (phase 66.8, CAMP-05): the email or password
-- started, an attempt refused, sent or failed, and the form left. A record holds
-- the names of the parts still missing, never what was typed.
--
-- The list is copied in supabase/functions/_shared/track-event-payload.ts and
-- src/lib/analytics/track.ts (with the click events in cta-attributes.ts);
-- supabase/functions/__tests__/track-event-payload.test.ts holds them equal.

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
	);
