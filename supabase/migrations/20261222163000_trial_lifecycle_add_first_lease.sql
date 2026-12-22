-- A fifth trial email: `add_first_lease`, for an owner who added a property and
-- then stopped before a lease. `add_first_property` goes only to an owner with
-- no property, so nothing reached them until three days before the trial ended.
--
-- Widens the send log's list of kinds. No row changes, and the function that
-- writes the new kind is deployed after this.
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
