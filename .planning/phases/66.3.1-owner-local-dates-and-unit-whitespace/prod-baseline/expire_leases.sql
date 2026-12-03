CREATE OR REPLACE FUNCTION public.expire_leases()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lease record;
  v_expired_count integer := 0;
begin
  for v_lease in
    select id, owner_user_id
    from public.leases
    where lease_status = 'active'
      and end_date < current_date
    for update skip locked
  loop
    -- update lease status to expired
    update public.leases
    set lease_status = 'expired', updated_at = now()
    where id = v_lease.id;

    -- single-writer invariant (NOTIF-01): notification via create_notification
    perform public.create_notification(
      v_lease.owner_user_id,
      'lease',
      'Lease Expired',
      'A lease has expired and needs attention.',
      'lease',
      v_lease.id,
      '/leases/' || v_lease.id::text
    );

    v_expired_count := v_expired_count + 1;
  end loop;

  raise notice 'expire_leases: expired % leases', v_expired_count;
end;
$function$
