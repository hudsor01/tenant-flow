-- Undoes maintenance_email_from_edge_function: the n8n maintenance email again,
-- with notify_n8n_maintenance() as production had it. Needs the n8n workflow
-- "TenantFlow Events" active.

drop trigger trg_maintenance_email on public.maintenance_requests;
drop function public.notify_maintenance_email();
delete from public.app_config where key = 'maintenance_email.url';

insert into public.app_config (key, value)
values (
	'n8n.webhook.maintenance_url',
	'https://n8n.thehudsonfam.com/webhook/tenantflow-maintenance'
)
on conflict (key) do update set value = excluded.value;

create function public.notify_n8n_maintenance()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
DECLARE
  v_webhook_url    text;
  v_webhook_secret text;
  v_event_type     text;
  v_owner_email    text;
  v_owner_name     text;
BEGIN
  SELECT value INTO v_webhook_url    FROM public.app_config WHERE key = 'n8n.webhook.maintenance_url';
  SELECT value INTO v_webhook_secret FROM public.app_config WHERE key = 'n8n.webhook.secret';

  IF v_webhook_url IS NULL OR v_webhook_url = ''
     OR v_webhook_secret IS NULL OR v_webhook_secret = '' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  v_event_type := TG_OP;

  SELECT email, full_name INTO v_owner_email, v_owner_name
  FROM public.users WHERE id = NEW.owner_user_id;

  -- config-driven suppression (synthetic CI accounts etc.)
  IF public.is_notification_suppressed(v_owner_email) THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url     := v_webhook_url,
    body    := jsonb_build_object(
      'type',         v_event_type,
      'table',        'maintenance_requests',
      'owner_email',  v_owner_email,
      'owner_name',   v_owner_name,
      'record',       row_to_json(NEW)::jsonb
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_webhook_secret
    ),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
END;
$function$;

revoke all on function public.notify_n8n_maintenance() from public, anon, authenticated;

create trigger trg_maintenance_notify_n8n
	after insert or update on public.maintenance_requests
	for each row execute function public.notify_n8n_maintenance();
