-- query: select conrelid::regclass, pg_get_constraintdef(oid) from pg_constraint where conname = 'gate_events_feature_check'
-- captured: 2026-12-14 16:32 CST (production bshjmbshupiibfiewpxb, Management API read-only endpoint)
-- table: public.gate_events; 2 values. gate_events holds 3 rows, all feature 'premium_reports'.
-- Also: select to_regclass('public.tenant_notices') -> null (table absent).
CHECK ((feature = ANY (ARRAY['esign'::text, 'premium_reports'::text])))

-- query: select conrelid::regclass, conname, pg_get_constraintdef(oid) from pg_constraint
--        where conrelid in ('public.rent_charges'::regclass, 'public.documents'::regclass) and contype = 'f'
-- captured: 2026-12-14 16:32 CST (same endpoint)
-- documents     documents_owner_user_id_fkey     FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE SET NULL
-- rent_charges  rent_charges_lease_id_fkey       FOREIGN KEY (lease_id) REFERENCES leases(id) ON DELETE CASCADE
-- rent_charges  rent_charges_owner_user_id_fkey  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
-- rent_charges  rent_charges_reverses_id_fkey    FOREIGN KEY (reverses_id) REFERENCES rent_charges(id)
-- Decision: tenant_notices.owner_user_id references public.users(id) on delete cascade, matching rent_charges.
