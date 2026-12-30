-- Sign-ups that never confirm their email (2026-12-30).
--
-- An ad visitor mistyped their address: the confirmation email bounced, the
-- page kept saying "check your email", and they signed up again. Others whose
-- email arrived never opened it, and got a welcome email whose button leads to
-- a page they cannot open until they confirm.
--
--   1. signup_email_bounced: the confirmation page asks (through the
--      signup-email-status Edge Function) whether its email came back.
--   2. owner_email_confirmations: trial-lifecycle reads who has confirmed, so
--      the welcome waits for it and one reminder goes to who has not.
--   3. The send log takes the reminder's kind.
--
-- Both functions answer for service_role only.

create index idx_email_deliverability_recipient_event
  on public.email_deliverability (recipient_email, event_at desc);

-- Whether the newest sign-up or sign-in email to an account that is still
-- unconfirmed came back. False for a confirmed or unknown account, so the
-- answer says nothing about who has one.
create function public.signup_email_bounced(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (
      select d.event_type = 'email.bounced'
      from auth.users a
      join public.email_deliverability d
        on d.recipient_email = lower(a.email)
      where a.id = p_user_id
        and a.email_confirmed_at is null
        and d.template_tag = 'auth'
        and d.event_type in ('email.delivered', 'email.bounced')
        and d.event_at >= a.created_at - interval '1 minute'
      order by d.event_at desc, d.event_type
      limit 1
    ),
    false
  );
$$;

revoke all on function public.signup_email_bounced(uuid)
  from public, anon, authenticated;
grant execute on function public.signup_email_bounced(uuid) to service_role;

comment on function public.signup_email_bounced(uuid) is
  'Whether the newest auth email to this still-unconfirmed account bounced. False for a confirmed or unknown account. service_role only: the signup-email-status and trial-lifecycle Edge Functions.';

create function public.owner_email_confirmations(p_owner_ids uuid[])
returns table (owner_user_id uuid, confirmed_at timestamptz, bounced boolean)
language sql
stable
security definer
set search_path to ''
as $$
  select a.id, a.email_confirmed_at, public.signup_email_bounced(a.id)
  from auth.users a
  where a.id = any (p_owner_ids);
$$;

revoke all on function public.owner_email_confirmations(uuid[])
  from public, anon, authenticated;
grant execute on function public.owner_email_confirmations(uuid[]) to service_role;

comment on function public.owner_email_confirmations(uuid[]) is
  'When each owner confirmed their email (null: not yet) and whether the email asking them to bounced. service_role only: the trial-lifecycle Edge Function.';

alter table public.trial_lifecycle_emails
  drop constraint trial_lifecycle_emails_kind_check,
  add constraint trial_lifecycle_emails_kind_check
    check (kind in (
      'confirm_email',
      'welcome',
      'add_first_property',
      'add_first_lease',
      'trial_ending',
      'trial_ended'
    ));
