CREATE OR REPLACE FUNCTION public.start_lease_ledger(p_lease_id uuid, p_start_date date, p_opening_balance numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := (select auth.uid());
begin
  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  if not exists (
    select 1 from public.leases
    where id = p_lease_id and owner_user_id = v_owner
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  update public.leases
  set ledger_start_date = p_start_date
  where id = p_lease_id and owner_user_id = v_owner;

  -- Opening balance line (signed; positive = owed). type='opening' is exempt
  -- from the sign-discipline CHECK so a negative opening (credit) is allowed.
  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description
  )
  values (
    p_lease_id, v_owner, 'opening', p_opening_balance, p_start_date, p_start_date,
    'Opening balance'
  );

  -- QA 2026-11-29 F38: the rent already due from the start date shows now,
  -- not after the nightly run.
  perform public.generate_lease_rent_charges(p_lease_id);
end;
$function$

