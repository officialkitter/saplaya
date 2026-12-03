-- Web customer accounts: guest → account merge.
-- Additive only. Run after 20261125090000_paypal_payment_provider.sql.

create table if not exists public.guest_account_merges (
  guest_id uuid primary key,
  customer_id uuid not null references auth.users(id) on delete cascade,
  moved jsonb not null default '{}'::jsonb,
  merged_at timestamptz not null default now()
);
alter table public.guest_account_merges enable row level security;
-- No policies: only the service role (backend) reads or writes merges.

-- Moves a guest's (anonymous Supabase user's) records to a signed-in customer.
-- Idempotent: a second call for the same guest returns the first result.
create or replace function public.merge_guest_customer(p_guest uuid, p_customer uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_existing public.guest_account_merges;
  v_orders int := 0;
  v_payments int := 0;
  v_cash int := 0;
  v_addresses int := 0;
  v_moved jsonb;
begin
  if p_guest is null or p_customer is null or p_guest = p_customer then
    raise exception 'A distinct guest and customer are required.';
  end if;

  select * into v_existing from public.guest_account_merges where guest_id = p_guest;
  if found then
    if v_existing.customer_id <> p_customer then
      raise exception 'This guest session was already merged into another account.';
    end if;
    return v_existing.moved || jsonb_build_object('already_merged', true);
  end if;

  if not exists (select 1 from auth.users where id = p_guest and is_anonymous) then
    raise exception 'Only guest sessions can be merged.';
  end if;
  if exists (select 1 from auth.users where id = p_customer and is_anonymous) then
    raise exception 'Guest sessions cannot receive merged data.';
  end if;

  update public.orders set customer_id = p_customer where customer_id = p_guest;
  get diagnostics v_orders = row_count;
  update public.checkout_payments set customer_id = p_customer where customer_id = p_guest;
  get diagnostics v_payments = row_count;
  update public.cash_order_requests set customer_id = p_customer where customer_id = p_guest;
  get diagnostics v_cash = row_count;
  update public.customer_addresses set customer_id = p_customer, is_default = false where customer_id = p_guest;
  get diagnostics v_addresses = row_count;

  v_moved := jsonb_build_object('orders', v_orders, 'payments', v_payments, 'cash_requests', v_cash, 'addresses', v_addresses);
  insert into public.guest_account_merges (guest_id, customer_id, moved) values (p_guest, p_customer, v_moved);
  insert into public.audit_logs (action, actor_id, target_type, target_id, details)
  values ('guest_merged', p_customer, 'user', p_guest, v_moved);
  return v_moved;
end $$;

revoke all on function public.merge_guest_customer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_guest_customer(uuid, uuid) to service_role;
