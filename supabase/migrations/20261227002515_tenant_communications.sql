-- Phase 67 (COMMS-01, COMMS-02, COMMS-03): the owner's communication log on a
-- tenant record.
--
-- tenant_communications holds what the owner logs by hand (a note, a call, a
-- text, a visit, a letter, an email sent elsewhere) and every email
-- send-tenant-email sends. Only a row from that function has an email_status.
--
-- An entry is a record of what happened, so nobody edits one: there is no
-- UPDATE grant or policy. An owner may delete an entry they logged by hand (a
-- mistake), never a sent email. The INSERT grant names columns, so an owner's
-- request cannot set the send fields or created_at (when it was added).
--
-- tenant_communication_history is what the tenant page reads: those rows plus
-- the late notices emailed from a lease's ledger (tenant_notices), which stay
-- in their own table rather than being copied. security_invoker keeps both
-- tables' RLS on the reader.
--
-- anonymize_deleted_user gains one delete: the log is the owner's private
-- writing. The body is otherwise production's (md5(prosrc)
-- ffced7b83839f52f2584019b1236f482), kept verbatim in the rollback.

create table public.tenant_communications (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.users(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null check (channel in ('note', 'call', 'text', 'in_person', 'letter', 'email')),
  occurred_at timestamptz not null default now(),
  subject text check (char_length(subject) between 1 and 150),
  body text not null check (char_length(btrim(body)) >= 1 and char_length(body) <= 5000),
  sent_to text,
  email_status text check (email_status in ('pending', 'sent', 'failed')),
  resend_message_id text,
  created_at timestamptz not null default now(),
  constraint tenant_communications_sent_email_check check (
    email_status is null
    or (channel = 'email' and subject is not null and sent_to is not null)
  )
);

create index tenant_communications_tenant_occurred_idx
  on public.tenant_communications (tenant_id, occurred_at desc, id desc);
create index tenant_communications_owner_user_id_idx
  on public.tenant_communications (owner_user_id);

alter table public.tenant_communications enable row level security;

revoke all on table public.tenant_communications from anon, authenticated;
grant select, delete on table public.tenant_communications to authenticated;
grant insert (owner_user_id, tenant_id, channel, occurred_at, body)
  on table public.tenant_communications to authenticated;

create policy tenant_communications_select_own
  on public.tenant_communications
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

create policy tenant_communications_insert_own
  on public.tenant_communications
  for insert
  to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and email_status is null
    and occurred_at <= now() + interval '5 minutes'
    and exists (
      select 1
      from public.tenants t
      where t.id = tenant_communications.tenant_id
        and t.owner_user_id = (select auth.uid())
        and t.status <> 'inactive'
    )
  );

create policy tenant_communications_insert_requires_active_plan
  on public.tenant_communications
  as restrictive
  for insert
  to authenticated
  with check ((select public.assert_owner_can_write()));

create policy tenant_communications_delete_own_logged
  on public.tenant_communications
  for delete
  to authenticated
  using (owner_user_id = (select auth.uid()) and email_status is null);

comment on table public.tenant_communications is
  'The owner''s communication log on a tenant: entries logged by hand (email_status null) and emails sent by the send-tenant-email Edge Function. Never updated by an owner; only a hand-logged entry can be deleted.';

create view public.tenant_communication_history
  with (security_invoker = true)
as
  select
    c.id,
    c.tenant_id,
    'communication'::text as source,
    c.channel,
    c.occurred_at,
    c.subject,
    c.body,
    c.sent_to,
    c.email_status,
    null::date as period_month
  from public.tenant_communications c
  union all
  select
    n.id,
    n.tenant_id,
    'late_notice'::text as source,
    'email'::text as channel,
    coalesce(n.emailed_at, n.created_at) as occurred_at,
    null::text as subject,
    null::text as body,
    null::text as sent_to,
    n.email_status,
    n.period_month
  from public.tenant_notices n
  where n.email_status = 'sent';

revoke all on table public.tenant_communication_history from anon, authenticated;
grant select on table public.tenant_communication_history to authenticated;

comment on view public.tenant_communication_history is
  'One tenant''s history, read by the tenant page: tenant_communications plus the late notices emailed to them. security_invoker, so both tables'' RLS applies.';

CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_has_active_leases boolean;
begin
  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception 'user % not found', p_user_id;
  end if;

  select exists(
    select 1 from public.leases
    where owner_user_id = p_user_id and lease_status = 'active'
  ) into v_has_active_leases;

  if v_has_active_leases then
    raise exception 'Cannot delete account with active leases. Please end all leases first.';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  update public.activity set description = '[deleted user activity]' where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.notifications_archive where user_id = p_user_id;
  delete from public.user_preferences where user_id = p_user_id;
  delete from public.notification_settings where user_id = p_user_id;

  -- Phase 66 (D-12). Applications belong to a departing owner; see header (c).
  -- Applications first: link_id is ON DELETE SET NULL against
  -- rental_application_links, so the reverse order would set-null rows that are
  -- being deleted in the same statement block.
  delete from public.rental_applications where owner_user_id = p_user_id;
  delete from public.rental_application_links where owner_user_id = p_user_id;

  -- 2026-11-25: funnel events stay as anonymous counts, unlinked.
  update public.analytics_events set user_id = null where user_id = p_user_id;
  delete from public.signup_attribution where user_id = p_user_id;
  delete from public.owner_feedback where owner_user_id = p_user_id;
  -- 2026-12-26: imported bank files, their rows with them.
  delete from public.bank_accounts where owner_user_id = p_user_id;
  -- 2026-12-26: private notes about tenants, and the emails sent to them.
  delete from public.tenant_communications where owner_user_id = p_user_id;

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      status = 'inactive'
  where id = p_user_id;
end;
$function$;
