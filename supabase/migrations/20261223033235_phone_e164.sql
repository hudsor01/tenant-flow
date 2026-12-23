-- LEFT-05 (fix list UX-10): phone numbers are stored in E.164 (+15125550142).
-- They were saved as typed ("5125550142", "(512) 555-0142"). Forms, imports,
-- the application RPC and Edge Functions all write phones, so a trigger does
-- it for every path. The app shows them with formatPhone
-- (src/lib/formatters/phone.ts), which reads the same numbers as US ones.

create or replace function public.to_e164(p_phone text)
  returns text
  language plpgsql
  immutable
  parallel safe
  set search_path = ''
as $$
declare
  v_text text := nullif(public.js_trim(p_phone), '');
  v_digits text := pg_catalog.regexp_replace(v_text, '[^0-9]', '', 'g');
begin
  -- Anything but one leading + and separators (an "ext 4") stays as typed.
  if v_text is null or v_text !~ '^\+?[0-9\s().-]+$' then
    return v_text;
  end if;

  if v_text like '+%' then
    -- With its country code: 8 to 15 digits, and a US number has 11.
    if v_digits like '1%' and pg_catalog.length(v_digits) <> 11 then
      return v_text;
    end if;
    if pg_catalog.length(v_digits) between 8 and 15 then
      return '+' || v_digits;
    end if;
    return v_text;
  end if;

  if pg_catalog.length(v_digits) = 10 then
    return '+1' || v_digits;
  end if;
  if pg_catalog.length(v_digits) = 11 and v_digits like '1%' then
    return '+' || v_digits;
  end if;

  -- A partial number, or a foreign one without its country code.
  return v_text;
end;
$$;

comment on function public.to_e164(text) is
  'A phone number in E.164, read as a US number unless it starts with +. What it cannot read for certain (an extension, too few digits) stays as typed; blank is null.';

-- The trigger runs as the writing role, which needs EXECUTE. A pure string
-- function, so the grant exposes nothing.
revoke all on function public.to_e164(text) from public, anon;
grant execute on function public.to_e164(text) to authenticated, service_role;

create or replace function public.normalize_phones()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  case tg_table_name
    when 'tenants', 'users' then
      new.phone := public.to_e164(new.phone);
      new.emergency_contact_phone := public.to_e164(new.emergency_contact_phone);
    when 'vendors' then
      new.phone := public.to_e164(new.phone);
    when 'rental_applications' then
      new.applicant_phone := public.to_e164(new.applicant_phone);
      new.current_landlord_phone := public.to_e164(new.current_landlord_phone);
      new.reference_1_phone := public.to_e164(new.reference_1_phone);
      new.reference_2_phone := public.to_e164(new.reference_2_phone);
  end case;
  return new;
end;
$$;

revoke all on function public.normalize_phones() from public, anon, authenticated;

create or replace trigger normalize_phones
  before insert or update of phone, emergency_contact_phone on public.tenants
  for each row execute function public.normalize_phones();
create or replace trigger normalize_phones
  before insert or update of phone, emergency_contact_phone on public.users
  for each row execute function public.normalize_phones();
create or replace trigger normalize_phones
  before insert or update of phone on public.vendors
  for each row execute function public.normalize_phones();
create or replace trigger normalize_phones
  before insert or update of applicant_phone, current_landlord_phone,
    reference_1_phone, reference_2_phone on public.rental_applications
  for each row execute function public.normalize_phones();

-- The rows already stored; the triggers above rewrite each one.
update public.tenants set phone = phone, emergency_contact_phone = emergency_contact_phone
 where phone is distinct from public.to_e164(phone)
    or emergency_contact_phone is distinct from public.to_e164(emergency_contact_phone);
update public.users set phone = phone, emergency_contact_phone = emergency_contact_phone
 where phone is distinct from public.to_e164(phone)
    or emergency_contact_phone is distinct from public.to_e164(emergency_contact_phone);
update public.vendors set phone = phone
 where phone is distinct from public.to_e164(phone);
update public.rental_applications
   set applicant_phone = applicant_phone,
       current_landlord_phone = current_landlord_phone,
       reference_1_phone = reference_1_phone,
       reference_2_phone = reference_2_phone
 where applicant_phone is distinct from public.to_e164(applicant_phone)
    or current_landlord_phone is distinct from public.to_e164(current_landlord_phone)
    or reference_1_phone is distinct from public.to_e164(reference_1_phone)
    or reference_2_phone is distinct from public.to_e164(reference_2_phone);
