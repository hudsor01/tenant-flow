-- Undoes narrow_function_rights. pg_stat_monitor is not put back: it recorded
-- nothing; turn it on under Database > Extensions if it is ever wanted.

drop policy service_role_only on public.storage_object_deletions;
drop policy service_role_only on public.blog_rag_chunks;
grant select, insert, update, delete on table public.blog_rag_chunks to authenticated;

alter function public.assert_owner_can_write() security definer;
alter function public.get_billing_insights(uuid, timestamp without time zone, timestamp without time zone) security definer;
alter function public.get_collection_rate(uuid, date, date) security definer;
alter function public.get_current_owner_user_id() security definer;
alter function public.get_dashboard_data_v2(uuid, date) security definer;
alter function public.get_dashboard_stats(uuid, date) security definer;
alter function public.get_deliverability_stats(integer) security definer;
alter function public.get_esign_usage_current_month() security definer;
alter function public.get_expense_recurrence_bounds(uuid) security definer;
alter function public.get_expense_summary(uuid, date, date, date) security definer;
alter function public.get_financial_overview(uuid, date, date, date) security definer;
alter function public.get_funnel_stats(timestamp with time zone, timestamp with time zone) security definer;
alter function public.get_lease_ledger(uuid) security definer;
alter function public.get_lease_ledger_summary(uuid, date) security definer;
alter function public.get_maintenance_analytics(uuid, date) security definer;
alter function public.get_maintenance_stats(uuid, timestamp with time zone) security definer;
alter function public.get_occupancy_trends_optimized(uuid, integer, date) security definer;
alter function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) security definer;
alter function public.get_rent_roll(date, date) security definer;
alter function public.get_revenue_trends_optimized(uuid, integer, date) security definer;
alter function public.get_unit_stats(uuid) security definer;
alter function public.search_documents(text, text, text[], timestamp with time zone, timestamp with time zone, integer, integer) security definer;

revoke execute on function
  public.dashboard_lease_position(uuid, date),
  public.expense_occurrence_date(date, integer, integer),
  public.expense_recurrence_latest_entry_date(uuid, date, text, date),
  public.expense_recurrence_running(boolean, date, date),
  public.owner_local_day(date),
  public.rent_charge_is_late(text, boolean, date, integer, numeric, numeric, date),
  public.rent_ledger_leases(uuid),
  public.rent_ledger_receipts(uuid),
  public.rent_ledger_receipts_of_properties(uuid, uuid[], date, date)
from authenticated, service_role;

grant execute on function
  public.audit_for_all_policies(text),
  public.calculate_maintenance_metrics(uuid, uuid, uuid, uuid),
  public.calculate_monthly_metrics(uuid, date),
  public.check_user_feature_access(text, text),
  public.get_common_errors(integer, integer),
  public.get_dashboard_time_series(uuid, text, integer, date),
  public.get_error_prone_users(integer, integer),
  public.get_error_summary(integer),
  public.get_invoice_statistics(uuid),
  public.get_lease_stats(uuid, date),
  public.get_marketing_funnel(integer),
  public.get_metric_trend(uuid, text, text),
  public.get_property_performance_cached(uuid),
  public.get_property_performance_trends(uuid),
  public.get_property_performance_with_trends(uuid, text, integer),
  public.get_stripe_customer_by_user_id(uuid),
  public.get_subscription_status(text),
  public.get_tenant_stats(uuid),
  public.get_user_dashboard_activities(text, integer, integer),
  public.get_user_profile(uuid),
  public.log_user_error(text, text, text, text, jsonb, text, inet),
  public.match_blog_rag_chunks(extensions.vector, integer),
  public.search_properties(uuid, text, integer)
to authenticated;
