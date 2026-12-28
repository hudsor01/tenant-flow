-- Rollback of 20261228172603_owner_digest.sql. Drops the send log, so a later
-- re-apply could email the same month again: keep the switch off until the
-- next month. Deploy the Edge Functions that do not read monthly_summary first.
select cron.unschedule('send-owner-digest');
drop function public.invoke_send_owner_digest();
drop function public.owner_digest(uuid, date);
drop function public.claim_owner_digests(integer, uuid);
drop table public.owner_digests;
delete from public.app_config where key like 'owner_digest.%';
alter table public.notification_settings drop column monthly_summary;
