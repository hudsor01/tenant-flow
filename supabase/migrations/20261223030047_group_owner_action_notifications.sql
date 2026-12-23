-- LEFT-04 (fix list UX-18): several changes an owner makes in a row raise one
-- notification with a count, not one per record. The bulk "Mark signed" on 10
-- leases, or setting up 4 maintenance requests by hand, used to add 10 and 4.
--
-- Only the owner's own actions group: auth.uid() is the owner in their browser
-- session and null for Edge Functions, crons and token pages. A tenant's
-- signature, a new application or late rent always gets its own row.

-- cleanup_old_notifications archives with `insert ... select n.*`, so the two
-- tables must keep the same columns in the same order.
alter table public.notifications
  add column if not exists group_entity_ids uuid[];
alter table public.notifications_archive
  add column if not exists group_entity_ids uuid[];

comment on column public.notifications.group_entity_ids is
  'The records a grouped notification covers (two or more). Null on a notification about one record, which entity_id names.';

create or replace function public.create_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text default null::text,
  p_entity_type text default null::text,
  p_entity_id uuid default null::uuid,
  p_action_url text default null::text
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_ids uuid[];
  v_group_title text;
  v_group_url text;
begin
  case p_type
    when 'maintenance_created' then
      v_group_title := 'new maintenance requests';
      v_group_url := '/maintenance';
    when 'maintenance_status' then
      v_group_title := 'maintenance requests changed status';
      v_group_url := '/maintenance';
    when 'lease_executed' then
      v_group_title := 'leases fully executed';
      v_group_url := '/leases';
    else
      v_group_title := null;
  end case;

  if v_group_title is not null
     and p_entity_id is not null
     and (select auth.uid()) = p_user_id then
    -- The unread notification of this kind from the last 10 minutes, counted
    -- from its latest change. One already read is never changed.
    select n.id, coalesce(n.group_entity_ids, array[n.entity_id])
      into v_id, v_ids
      from public.notifications n
     where n.user_id = p_user_id
       and n.notification_type = p_type
       and n.is_read is not true
       and n.created_at > now() - interval '10 minutes'
       and (n.entity_id is not null or n.group_entity_ids is not null)
     order by n.created_at desc, n.id desc
     limit 1
       for update;

    if v_id is not null then
      if not (p_entity_id = any (v_ids)) then
        v_ids := v_ids || p_entity_id;
      end if;

      if cardinality(v_ids) = 1 then
        -- The same record again: its notification says the latest.
        update public.notifications
           set title = p_title,
               message = p_message,
               action_url = p_action_url,
               created_at = now()
         where id = v_id;
      else
        update public.notifications
           set title = cardinality(v_ids) || ' ' || v_group_title,
               message = 'Latest: ' || p_message,
               entity_id = null,
               action_url = v_group_url,
               group_entity_ids = v_ids,
               created_at = now()
         where id = v_id;
      end if;

      return v_id;
    end if;
  end if;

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

-- Restated: only triggers, crons and Edge Functions write notifications.
revoke all on function public.create_notification(uuid, text, text, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_notification(uuid, text, text, text, text, uuid, text)
  to service_role;
