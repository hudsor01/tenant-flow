-- Undoes group_owner_action_notifications: one notification per record again.
-- Notifications already grouped keep their title and link.
create or replace function public.create_notification(p_user_id uuid, p_type text, p_title text, p_message text default null::text, p_entity_type text default null::text, p_entity_id uuid default null::uuid, p_action_url text default null::text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
begin
  insert into public.notifications (
    user_id,
    notification_type,
    title,
    message,
    entity_type,
    entity_id,
    action_url
  )
  values (
    p_user_id,
    p_type,
    p_title,
    p_message,
    p_entity_type,
    p_entity_id,
    p_action_url
  )
  returning id into v_id;

  return v_id;
end;
$function$;

-- Both or neither: the archive copies whole rows.
alter table public.notifications drop column if exists group_entity_ids;
alter table public.notifications_archive drop column if exists group_entity_ids;
