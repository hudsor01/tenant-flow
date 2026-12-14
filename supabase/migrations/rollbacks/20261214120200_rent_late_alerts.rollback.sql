-- Rollback of 20261214120200_rent_late_alerts.sql. Everything it created is new
-- in phase 66.5, so restoring production means dropping it. The migration
-- schedules no cron job (D-32); if plan 25's scheduling migration has been
-- applied, run its rollback first so no job calls a dropped function.
-- Dropping the table discards the alert history; the rent_late notifications
-- already created stay in public.notifications.

drop function if exists public.invoke_send_rent_late_alerts();
drop function if exists public.claim_rent_late_alerts(integer, uuid);
drop function if exists public.queue_rent_late_alerts(uuid);
drop function if exists public.unit_display_label(text);

drop table if exists public.rent_late_alerts;

alter table public.notification_settings drop column if exists rent_late;

delete from public.app_config where key in ('rent_late_delivery_enabled', 'rent_late.drain_url', 'rent_late.drain_secret', 'sentry.cron.send_rent_late_alerts_url');
