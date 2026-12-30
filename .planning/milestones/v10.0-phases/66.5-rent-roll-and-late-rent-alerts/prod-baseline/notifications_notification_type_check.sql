-- query: select conrelid::regclass, pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_notification_type_check'
-- captured: 2026-12-14 16:23 CST (production bshjmbshupiibfiewpxb, Management API read-only endpoint)
-- table: public.notifications; 11 values. Also: select count(*) from pg_proc where proname = 'rent_charge_is_late' -> 0
CHECK ((notification_type = ANY (ARRAY['maintenance'::text, 'lease'::text, 'payment'::text, 'system'::text, 'lease_signed'::text, 'lease_executed'::text, 'lease_finalize_failed'::text, 'maintenance_created'::text, 'maintenance_status'::text, 'lease_renewal_reminder'::text, 'application_received'::text])))
