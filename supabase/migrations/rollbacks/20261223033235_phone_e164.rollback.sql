-- Undoes phone_e164: phones are stored as typed again. Numbers already in
-- E.164 stay so; the app reads both.
drop trigger if exists normalize_phones on public.tenants;
drop trigger if exists normalize_phones on public.users;
drop trigger if exists normalize_phones on public.vendors;
drop trigger if exists normalize_phones on public.rental_applications;
drop function if exists public.normalize_phones();
drop function if exists public.to_e164(text);
