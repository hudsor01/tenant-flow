-- Undoes 20261228212107_harden_definer_functions.sql: the owner guards compare
-- with != again, pg_temp leaves the paths, and the seven trigger functions get
-- their grants back.
do $undo$
declare
	c_guard constant text := 'is distinct from (\(select auth\.uid\(\)\)(?:::text)?)(?: and \(select auth\.role\(\)\) is distinct from ''service_role'')? then';
	r record;
begin
	for r in
		select p.oid, pg_get_functiondef(p.oid) as def
		from pg_proc as p
		where p.pronamespace = 'public'::regnamespace
			and p.prokind = 'f'
			and p.prosrc ~* c_guard
			-- Written with `is distinct from` before this migration.
			and p.proname <> 'get_collection_rate'
	loop
		execute regexp_replace(r.def, c_guard, '!= \1 then', 'i');
	end loop;

	for r in
		select p.oid, substr(c, length('search_path=') + 1) as path
		from pg_proc as p, unnest(p.proconfig) as c
		where p.pronamespace = 'public'::regnamespace
			and p.prosecdef
			and c like 'search\_path=%, pg\_temp'
	loop
		execute format(
			'alter function %s set search_path to %s',
			r.oid::regprocedure, regexp_replace(r.path, ', pg_temp$', '')
		);
	end loop;
end;
$undo$;

grant execute on function public.documents_refresh_search_vector() to public;
grant execute on function public.enforce_storage_quota() to public;
grant execute on function public.guard_user_self_update() to public;
grant execute on function public.rent_ledger_append_only() to public;
grant execute on function public.set_updated_at() to public;
grant execute on function public.set_updated_at_metadata() to public;
grant execute on function public.update_property_search_vector() to public;
