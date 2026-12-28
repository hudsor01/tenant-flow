-- The Terms and Privacy Policy versions each account accepted (Phase 69.1,
-- LEGAL-01).
--
-- The sign-up form and the login page say that creating an account accepts
-- both documents. An email sign-up carries the two versions (their "Last
-- Updated" dates) in its user metadata, and a trigger on auth.users saves
-- them. A Google sign-up carries nothing of ours, so the app claims the
-- record on the account's first page load, within a day.
--
-- The versions are what the browser says it showed. The account, the method
-- and the time are the server's. Neither path can fail a sign-up.
--
-- ROLLBACK: rollbacks/20261228165430_legal_acceptances.rollback.sql

create table public.legal_acceptances (
	id uuid primary key default gen_random_uuid(),
	owner_user_id uuid not null references public.users (id) on delete cascade,
	terms_version text not null
		check (terms_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	privacy_version text not null
		check (privacy_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	method text not null check (method in ('email', 'google', 'other')),
	accepted_at timestamptz not null default now(),
	unique (owner_user_id, terms_version, privacy_version)
);

comment on table public.legal_acceptances is
	'Terms and Privacy Policy versions accepted at sign-up. Written only by the auth.users trigger and claim_legal_acceptance.';

alter table public.legal_acceptances enable row level security;
revoke all on public.legal_acceptances from public, anon, authenticated;
grant select on public.legal_acceptances to authenticated;

create policy legal_acceptances_select_own on public.legal_acceptances
	for select to authenticated
	using (owner_user_id = (select auth.uid()));

-- The one writer. False when the account already has a record or a version is
-- not a date.
create function public.write_legal_acceptance(
	p_user_id uuid,
	p_terms text,
	p_privacy text,
	p_provider text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
	if p_terms is null or p_privacy is null
		or p_terms !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
		or p_privacy !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
		or exists (
			select 1 from public.legal_acceptances as a
			where a.owner_user_id = p_user_id
		) then
		return false;
	end if;
	insert into public.legal_acceptances
		(owner_user_id, terms_version, privacy_version, method)
	values (
		p_user_id, p_terms, p_privacy,
		case when p_provider in ('email', 'google') then p_provider else 'other' end
	)
	on conflict do nothing;
	return found;
end;
$function$;
revoke all on function public.write_legal_acceptance(uuid, text, text, text)
	from public, anon, authenticated, service_role;

create function public.record_legal_acceptance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
	begin
		perform public.write_legal_acceptance(
			new.id,
			new.raw_user_meta_data -> 'legal' ->> 'terms',
			new.raw_user_meta_data -> 'legal' ->> 'privacy',
			new.raw_app_meta_data ->> 'provider'
		);
	exception when others then
		raise warning 'record_legal_acceptance: % (%)', sqlerrm, sqlstate;
	end;
	return new;
end;
$function$;
revoke all on function public.record_legal_acceptance()
	from public, anon, authenticated, service_role;

-- Fires after ensure_public_user_trigger (triggers run in name order), so the
-- public.users row it references exists.
create trigger record_legal_acceptance_trigger
	after insert on auth.users
	for each row execute function public.record_legal_acceptance();

create function public.claim_legal_acceptance(p_terms text, p_privacy text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_user_id uuid := (select auth.uid());
	v_provider text;
begin
	select u.raw_app_meta_data ->> 'provider' into v_provider
	from auth.users as u
	where u.id = v_user_id
		and u.created_at > now() - interval '1 day';
	if not found then
		return false;
	end if;
	return public.write_legal_acceptance(v_user_id, p_terms, p_privacy, v_provider);
end;
$function$;
revoke all on function public.claim_legal_acceptance(text, text)
	from public, anon, authenticated, service_role;
grant execute on function public.claim_legal_acceptance(text, text) to authenticated;
