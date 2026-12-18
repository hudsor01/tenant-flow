-- query: select polname, polcmd, polroles::regrole[]::text, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid) from pg_policy where polrelid = 'public.rent_receipts'::regclass and polname = 'rent_receipts_insert'
-- captured: 2026-12-14 16:23 CST (production bshjmbshupiibfiewpxb, Management API read-only endpoint)
-- polcmd: a (INSERT); roles: {authenticated}; using: null. Third EXISTS reads (c.lease_id = c.lease_id): always true (RESEARCH Pitfall 6, D-29)
-- with check:
((owner_user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM leases l
  WHERE ((l.id = rent_receipts.lease_id) AND (l.owner_user_id = ( SELECT auth.uid() AS uid))))) AND (EXISTS ( SELECT 1
   FROM rent_charges c
  WHERE ((c.id = rent_receipts.charge_id) AND (c.lease_id = c.lease_id) AND (c.owner_user_id = ( SELECT auth.uid() AS uid))))))
