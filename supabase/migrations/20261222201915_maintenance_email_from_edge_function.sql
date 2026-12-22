-- The owner's maintenance email comes from the send-maintenance-email Edge
-- Function instead of n8n.
--
-- WHY. The n8n email had no branding, put the request's title and description
-- into its HTML unescaped, and went out whatever the owner's notification
-- settings said. The function uses the shared branded layout, escapes every
-- value, and honours the email and maintenance switches, bounces and
-- complaints.
--
-- WHAT CHANGES. The trigger posts the request's id, the change and its status;
-- the function reads the rest. It fires for the same two events as before: a
-- new request, and an update that changes the status. n8n no longer receives
-- maintenance requests, so its URL is removed.
--
-- ORDER. Deploy send-maintenance-email first: it must exist when the trigger
-- posts to it. The Bearer is reminders.drain_secret, the database's copy of
-- REMINDERS_INVOKE_SECRET, so no new secret is needed.
--
-- ROLLBACK: supabase/migrations/rollbacks/
-- 20261222201915_maintenance_email_from_edge_function.rollback.sql.

insert into public.app_config (key, value)
values (
	'maintenance_email.url',
	'https://bshjmbshupiibfiewpxb.supabase.co/functions/v1/send-maintenance-email'
)
on conflict (key) do update set value = excluded.value;

create function public.notify_maintenance_email()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
	v_url    text;
	v_secret text;
	v_email  text;
begin
	if tg_op = 'UPDATE' and new.status is not distinct from old.status then
		return new;
	end if;

	select value into v_url    from public.app_config where key = 'maintenance_email.url';
	select value into v_secret from public.app_config where key = 'reminders.drain_secret';
	if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
		return new;
	end if;

	-- The synthetic CI owners write many requests: skip the call. The function
	-- checks this again, with every other suppression.
	select email into v_email from public.users where id = new.owner_user_id;
	if public.is_notification_suppressed(v_email) then
		return new;
	end if;

	perform net.http_post(
		url     := v_url,
		body    := jsonb_build_object(
			'request_id', new.id,
			'event',      case when tg_op = 'INSERT' then 'created' else 'status_changed' end,
			'status',     new.status,
			'changed_at', clock_timestamp()
		),
		headers := jsonb_build_object(
			'Content-Type',  'application/json',
			'Authorization', 'Bearer ' || v_secret
		),
		timeout_milliseconds := 5000
	);

	return new;
end;
$function$;

revoke all on function public.notify_maintenance_email() from public, anon, authenticated;

drop trigger trg_maintenance_notify_n8n on public.maintenance_requests;
drop function public.notify_n8n_maintenance();

create trigger trg_maintenance_email
	after insert or update on public.maintenance_requests
	for each row execute function public.notify_maintenance_email();

delete from public.app_config where key = 'n8n.webhook.maintenance_url';
