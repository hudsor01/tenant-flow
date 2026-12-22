-- Undoes trial_lifecycle_add_first_lease. Deploy the previous trial-lifecycle
-- function first: the current one claims the kind this removes.
--
-- The CHECK cannot be restored while a row holds the kind, so those log rows
-- go: they record sends of an email that no longer exists.
delete from public.trial_lifecycle_emails where kind = 'add_first_lease';

alter table public.trial_lifecycle_emails
  drop constraint trial_lifecycle_emails_kind_check,
  add constraint trial_lifecycle_emails_kind_check
    check (kind in (
      'welcome',
      'add_first_property',
      'trial_ending',
      'trial_ended'
    ));
