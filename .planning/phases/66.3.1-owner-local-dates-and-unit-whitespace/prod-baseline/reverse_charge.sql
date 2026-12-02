CREATE OR REPLACE FUNCTION public.reverse_charge(p_charge_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner  uuid := (select auth.uid());
  v_charge public.rent_charges;
begin
  select * into v_charge from public.rent_charges where id = p_charge_id;
  if v_charge.id is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.leases
    where id = v_charge.lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if v_charge.reverses_id is not null then
    return;
  end if;

  if exists (select 1 from public.rent_charges where reverses_id = p_charge_id) then
    return;
  end if;

  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description, reverses_id
  )
  values (
    v_charge.lease_id, v_charge.owner_user_id, v_charge.type, -v_charge.amount,
    v_charge.period_start, v_charge.due_date,
    'Reversal of ' || coalesce(v_charge.description, 'entry'), p_charge_id
  );

  insert into public.rent_receipts (
    charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id
  )
  select
    rr.charge_id, rr.lease_id, rr.owner_user_id, -rr.amount, rr.method,
    current_date, 'Reversal of receipt', rr.id
  from public.rent_receipts rr
  where rr.charge_id = p_charge_id
    and rr.reverses_id is null
    and not exists (
      select 1 from public.rent_receipts x where x.reverses_id = rr.id
    );
end;
$function$
