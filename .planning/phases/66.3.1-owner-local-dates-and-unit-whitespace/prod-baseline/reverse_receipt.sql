CREATE OR REPLACE FUNCTION public.reverse_receipt(p_receipt_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner   uuid := (select auth.uid());
  v_receipt public.rent_receipts;
begin
  select * into v_receipt from public.rent_receipts where id = p_receipt_id;
  if v_receipt.id is null then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.leases
    where id = v_receipt.lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if v_receipt.reverses_id is not null then
    return;
  end if;

  if exists (select 1 from public.rent_receipts where reverses_id = p_receipt_id) then
    return;
  end if;

  insert into public.rent_receipts (
    charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id
  )
  values (
    v_receipt.charge_id, v_receipt.lease_id, v_receipt.owner_user_id, -v_receipt.amount,
    v_receipt.method, current_date, 'Reversal of receipt', p_receipt_id
  );
end;
$function$
