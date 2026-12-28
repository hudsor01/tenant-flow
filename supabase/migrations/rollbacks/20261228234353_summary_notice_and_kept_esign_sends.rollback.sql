-- Rollback of summary_notice_and_kept_esign_sends.sql. Monthly summary
-- notifications, and e-sign sends whose lease is gone, are deleted: the
-- restored constraints refuse them.

drop trigger trg_notify_owner_digest_sent on public.owner_digests;
drop function public.notify_owner_digest_sent();

delete from public.notifications where notification_type = 'monthly_summary';
alter table public.notifications drop constraint notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
	check (notification_type = any (array['maintenance', 'lease', 'payment', 'system', 'lease_signed', 'lease_executed', 'lease_finalize_failed', 'maintenance_created', 'maintenance_status', 'lease_renewal_reminder', 'application_received', 'rent_late', 'key_date_due']));

delete from public.esign_events where lease_id is null;
alter table public.esign_events drop constraint esign_events_lease_id_fkey;
alter table public.esign_events add constraint esign_events_lease_id_fkey
	foreign key (lease_id) references public.leases (id) on delete cascade;
alter table public.esign_events alter column lease_id set not null;
comment on column public.esign_events.lease_id is null;
