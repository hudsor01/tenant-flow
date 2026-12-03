CREATE OR REPLACE FUNCTION public.queue_lease_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lease record;
  v_days_until_expiry integer;
begin
  for v_lease in
    select id, end_date
    from public.leases
    where
      lease_status = 'active'
      and end_date >= current_date
      and end_date <= (current_date + interval '30 days')
  loop
    v_days_until_expiry := v_lease.end_date - current_date;

    -- check each threshold independently so multiple reminders can be queued
    -- if more than one threshold matches in the same function run

    -- 30-day reminder: queue when lease expires in exactly 30 days
    if v_days_until_expiry = 30 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '30_days', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;

    -- 7-day reminder: queue when lease expires in exactly 7 days
    if v_days_until_expiry = 7 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '7_days', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;

    -- 1-day reminder: queue when lease expires in exactly 1 day
    if v_days_until_expiry = 1 then
      insert into public.lease_reminders (lease_id, reminder_type, lease_end_date)
      values (v_lease.id, '1_day', v_lease.end_date)
      on conflict (lease_id, reminder_type, lease_end_date) do nothing;
    end if;
  end loop;
end;
$function$
