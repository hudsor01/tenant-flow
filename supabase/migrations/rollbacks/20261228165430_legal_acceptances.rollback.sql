-- Rollback of 20261228165430_legal_acceptances.sql. Deletes every saved
-- acceptance: export the table first.
drop trigger if exists record_legal_acceptance_trigger on auth.users;
drop function if exists public.claim_legal_acceptance(text, text);
drop function if exists public.record_legal_acceptance();
drop function if exists public.write_legal_acceptance(uuid, text, text, text);
drop table if exists public.legal_acceptances;
