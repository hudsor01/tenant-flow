-- Rolls back subscription_payments. Take invoice.paid off the Stripe endpoint
-- and deploy stripe-webhooks without its handler first, or each payment event
-- fails and Stripe retries it. Every row is deleted; Stripe keeps the invoices.
drop table public.subscription_payments;
