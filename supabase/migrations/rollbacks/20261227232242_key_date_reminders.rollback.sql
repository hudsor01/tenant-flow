-- Rollback of key_date_reminders.sql. Redeploy send-lease-reminders from
-- before it first: that function calls claim_key_date_reminders and reads
-- notification_settings.key_dates. Key date notifications are deleted, as the
-- restored type check refuses them.

select cron.unschedule('queue-key-date-reminders');

drop function public.claim_key_date_reminders(integer, uuid);
drop function public.queue_key_date_reminders(uuid);
drop function public.property_key_date_name(text, text);
drop table public.property_key_date_reminders;

alter table public.notification_settings drop column key_dates;

delete from public.notifications where notification_type = 'key_date_due';
alter table public.notifications drop constraint notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
  check (notification_type = any (array['maintenance', 'lease', 'payment', 'system', 'lease_signed', 'lease_executed', 'lease_finalize_failed', 'maintenance_created', 'maintenance_status', 'lease_renewal_reminder', 'application_received', 'rent_late']));
