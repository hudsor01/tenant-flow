-- Undoes confirm_email_recovery. Deploy the previous trial-lifecycle function
-- first and delete signup-email-status: both call what this removes.
--
-- The CHECK cannot be restored while a row holds the kind, so those log rows
-- go: they record sends of an email that no longer exists.
delete from public.trial_lifecycle_emails where kind = 'confirm_email';

alter table public.trial_lifecycle_emails
  drop constraint trial_lifecycle_emails_kind_check,
  add constraint trial_lifecycle_emails_kind_check
    check (kind in (
      'welcome',
      'add_first_property',
      'add_first_lease',
      'trial_ending',
      'trial_ended'
    ));

drop function public.owner_email_confirmations(uuid[]);
drop function public.signup_email_bounced(uuid);
drop index public.idx_email_deliverability_recipient_event;
