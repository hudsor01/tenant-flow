-- Subscription payments (phase 66.8, plan 02): one row per paid TenantFlow
-- invoice, so a paying customer can be traced to the campaign that brought
-- them (public.signup_attribution).
--
-- WHY A TABLE. users.subscription_status says a subscription is active, not
-- that money arrived, and the stripe.* foreign tables make a live API call per
-- query. The stripe-webhooks function writes a row on invoice.paid, keyed by
-- the Stripe invoice id, so a repeated delivery adds nothing. An invoice paid
-- with 0.00 (a trial's first one) is not a payment and gets no row.
--
-- MONEY. Dollars, as everywhere here. amount is what was paid, sales tax
-- included; tax_amount is the tax within it. Refunds are not taken off.
--
-- NO BACKFILL. On 2026-12-23 no invoice in the account had an amount paid.
--
-- ACCESS. Service role only, like public.signup_attribution. The admin views
-- come later, as SECURITY DEFINER readers behind is_admin().
--
-- ACCOUNT DELETION keeps the rows, as it keeps other financial records. They
-- hold no name, email or card; the users row they point at is anonymized.
--
-- ROLLBACK: rollbacks/<version>_subscription_payments.rollback.sql.

create table public.subscription_payments (
	stripe_invoice_id text primary key,
	user_id uuid not null references public.users (id) on delete cascade,
	amount numeric(10, 2) not null
		constraint subscription_payments_amount_check check (amount > 0),
	tax_amount numeric(10, 2) not null default 0
		constraint subscription_payments_tax_amount_check check (tax_amount >= 0 and tax_amount <= amount),
	paid_at timestamptz not null,
	created_at timestamptz not null default now()
);

comment on table public.subscription_payments is
	'One row per paid TenantFlow subscription invoice, written by the stripe-webhooks Edge Function on invoice.paid. US dollars, before refunds; amount includes tax_amount. Service role only; kept when an account is anonymized.';

create index subscription_payments_user_id_paid_at_idx
	on public.subscription_payments (user_id, paid_at);

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE.
alter table public.subscription_payments enable row level security;
revoke all on table public.subscription_payments from public, anon, authenticated;

create policy service_role_only on public.subscription_payments
	for all to service_role using (true) with check (true);
