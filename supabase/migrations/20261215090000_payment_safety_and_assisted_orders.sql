-- Payment safety net and staff-assisted orders. Additive only.
--
-- verified_paid_at / settlement_error: set when the payment provider confirmed the money but the
-- order could not be created (for example stock ran out while the shopper was paying). Such
-- payments stay 'pending' so staff can retry them once the problem is fixed, or refund them.
-- last_checked_at: when the background check last asked the provider about a pending payment.
-- assisted_by: the employee who placed the order for a customer from the Claims page.

alter table public.checkout_payments
  add column if not exists verified_paid_at timestamptz,
  add column if not exists settlement_error text check (settlement_error is null or char_length(settlement_error) <= 500),
  add column if not exists last_checked_at timestamptz,
  add column if not exists assisted_by uuid references auth.users(id) on delete set null;

alter table public.orders
  add column if not exists assisted_by uuid references auth.users(id) on delete set null;

create index if not exists checkout_payments_pending_idx
  on public.checkout_payments (created_at desc)
  where status = 'pending';

create index if not exists orders_assisted_by_idx
  on public.orders (assisted_by, created_at desc)
  where assisted_by is not null;
