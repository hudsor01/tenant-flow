-- Phase 74 (HARD-01, HARD-02, HARD-03): defense in depth for the functions
-- that run as postgres, past RLS. No function's result changes for its owner.
--
-- 1. Name lookup. Only postgres may create objects in `public`, `stripe` and
--    `extensions`, so a client role can plant nothing there. A temporary table
--    is the exception: PostgreSQL searches pg_temp first for tables unless the
--    path names it, so a session's own temp table could stand in for a real
--    one. Naming pg_temp last closes that, as the PostgreSQL manual's "Writing
--    SECURITY DEFINER Functions Safely" does. Functions already on an empty
--    path keep it. An empty path on the rest would mean rewriting some 160
--    bodies for the same protection.
--
-- 2. Owner guards. `p_user_id != auth.uid()` is null, not true, when nobody is
--    signed in, so the guard let that call through and only the EXECUTE grants
--    stopped it. `is distinct from` refuses it. Five functions are also called
--    with the service key by generate-pdf and export-report, which have
--    already verified the owner: those name service_role as the one exception.
--
-- 3. Trigger functions keep no EXECUTE for client roles. Firing a trigger
--    checks no EXECUTE privilege.

do $harden$
declare
	-- Called with the service key: supabase/functions/_shared/
	-- tax-year-reports.ts and financial-analytics-report.ts.
	c_service constant text[] := array[
		'get_billing_insights',
		'get_expense_summary',
		'get_financial_overview',
		'get_property_performance_analytics',
		'get_revenue_trends_optimized'
	];
	c_signed_in constant text[] := array[
		'calculate_maintenance_metrics',
		'calculate_monthly_metrics',
		'check_user_feature_access',
		'get_dashboard_data_v2',
		'get_dashboard_stats',
		'get_dashboard_time_series',
		'get_invoice_statistics',
		'get_lease_stats',
		'get_maintenance_analytics',
		'get_maintenance_stats',
		'get_metric_trend',
		'get_occupancy_trends_optimized',
		'get_property_performance_cached',
		'get_property_performance_trends',
		'get_property_performance_with_trends',
		'get_stripe_customer_by_user_id',
		'get_tenant_stats',
		'get_unit_stats',
		'get_user_dashboard_activities',
		'get_user_profile',
		'get_user_sessions',
		'revoke_user_session',
		'search_properties'
	];
	c_guard constant text := '!=\s*(\(select auth\.uid\(\)\)(?:::text)?)\s+then';
	r record;
	v_path text;
	v_done integer := 0;
begin
	for r in
		select p.oid, p.proname, p.prosrc, pg_get_functiondef(p.oid) as def
		from pg_proc as p
		where p.pronamespace = 'public'::regnamespace
			and p.proname = any (c_service || c_signed_in)
		order by p.proname
	loop
		if (select count(*) from regexp_matches(r.prosrc, c_guard, 'gi')) <> 1 then
			raise exception '%: expected one owner guard to rewrite', r.oid::regprocedure;
		end if;
		execute regexp_replace(
			r.def,
			c_guard,
			case when r.proname = any (c_service)
				then 'is distinct from \1 and (select auth.role()) is distinct from ''service_role'' then'
				else 'is distinct from \1 then'
			end,
			'i'
		);
		v_done := v_done + 1;
	end loop;
	if v_done <> cardinality(c_service || c_signed_in) then
		raise exception 'rewrote % owner guards, expected %',
			v_done, cardinality(c_service || c_signed_in);
	end if;

	for r in
		select p.oid,
			(
				select substr(c, length('search_path=') + 1)
				from unnest(p.proconfig) as c
				where c like 'search\_path=%'
			) as path
		from pg_proc as p
		where p.pronamespace = 'public'::regnamespace
			and p.prosecdef
			and not exists (
				select 1 from pg_depend as d
				where d.classid = 'pg_proc'::regclass
					and d.objid = p.oid
					and d.deptype = 'e'
			)
	loop
		if r.path is null then
			raise exception '% runs as its owner with no search_path', r.oid::regprocedure;
		end if;
		v_path := btrim(r.path);
		continue when v_path in ('', '""') or v_path ~ '\mpg_temp\M';
		execute format(
			'alter function %s set search_path to %s, pg_temp',
			r.oid::regprocedure, v_path
		);
	end loop;

	for r in
		select p.oid
		from pg_proc as p
		where p.pronamespace = 'public'::regnamespace
			and p.prorettype = 'trigger'::regtype
			and (
				has_function_privilege('anon', p.oid, 'execute')
				or has_function_privilege('authenticated', p.oid, 'execute')
			)
	loop
		execute format(
			'revoke all on function %s from public, anon, authenticated',
			r.oid::regprocedure
		);
	end loop;
end;
$harden$;
