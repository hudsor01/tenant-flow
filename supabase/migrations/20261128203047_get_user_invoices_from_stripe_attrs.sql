-- Settings > Billing history read columns the Stripe wrapper does not have
-- (TENANT-FLOW-1K, 2026-11-28: "column i.amount_due does not exist", 42703).
--
-- get_user_invoices (20260305120000) was written against a synced Stripe
-- table with one column per invoice field. Since the Stripe FDW replaced it
-- (20260528223442), `stripe.invoices` exposes only id, customer, subscription,
-- status, total, currency, period_start, period_end and attrs (jsonb); every
-- other field is a key of attrs. So the function failed for every owner with a
-- stripe_customer_id, and billing history showed an error.
--
-- The body (from production's pg_get_functiondef, 2026-11-28) now reads
-- amount_due, amount_paid, created, invoice_pdf, hosted_invoice_url and
-- customer_email from attrs. Checked read-only on a live customer's invoices
-- first: amounts and created are JSON numbers (cents, unix seconds), the URLs
-- are present. The return signature, SECURITY DEFINER, search_path and the
-- caller check are unchanged, and CREATE OR REPLACE keeps the grants.

create or replace function public.get_user_invoices(p_limit integer default 50)
 returns table(invoice_id text, amount_due numeric, amount_paid numeric, status text, created_at timestamp with time zone, invoice_pdf text, hosted_invoice_url text, customer_email text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_stripe_customer_id text;
BEGIN
  -- Guard: caller must be authenticated
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Get the user's stripe_customer_id
  SELECT u.stripe_customer_id INTO v_stripe_customer_id
  FROM public.users u
  WHERE u.id = v_user_id;

  IF v_stripe_customer_id IS NULL THEN
    RETURN; -- No Stripe customer, return empty set
  END IF;

  -- stripe.invoices is the Stripe FDW: only id, customer and status are
  -- columns here; the rest are keys of attrs. Amounts are cents and created
  -- is unix seconds.
  RETURN QUERY
  SELECT
    i.id AS invoice_id,
    ((i.attrs->>'amount_due')::numeric / 100.0) AS amount_due,
    ((i.attrs->>'amount_paid')::numeric / 100.0) AS amount_paid,
    i.status::text AS status,
    to_timestamp((i.attrs->>'created')::bigint) AS created_at,
    i.attrs->>'invoice_pdf' AS invoice_pdf,
    i.attrs->>'hosted_invoice_url' AS hosted_invoice_url,
    i.attrs->>'customer_email' AS customer_email
  FROM stripe.invoices i
  WHERE i.customer = v_stripe_customer_id
  ORDER BY (i.attrs->>'created')::bigint DESC
  LIMIT GREATEST(1, LEAST(p_limit, 100));
END;
$function$;
