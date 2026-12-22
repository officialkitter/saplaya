-- Customer account deletion (Google Play account-deletion requirement).
-- Additive only: one settings column, one log table without personal data, one server-only function.
--
-- Orders and payments must stay for the books, and orders.customer_id cannot be empty, so a
-- deleted customer's orders and payments move to one placeholder "Deleted account" user. Their
-- name, phone, email, address and exact pins are removed from those rows (delivery pins are
-- rounded to about 1 km so area reports still work), then the real account is deleted and every
-- table linked to it with ON DELETE CASCADE (profile, addresses, saved cards, push tokens, lists,
-- assistant history, notifications and so on) goes with it.

alter table public.platform_settings
  add column if not exists deleted_account_user_id uuid;

create table if not exists public.account_deletions (
  id bigint generated always as identity primary key,
  deleted_at timestamptz not null default now(),
  source text not null check (source in ('app', 'web')),
  orders_kept integer not null default 0,
  payments_kept integer not null default 0
);
alter table public.account_deletions enable row level security;

create or replace function public.close_customer_account(p_user uuid, p_source text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sentinel uuid;
  v_orders integer := 0;
  v_payments integer := 0;
begin
  select deleted_account_user_id into v_sentinel from public.platform_settings where id = 'primary';
  if v_sentinel is null then raise exception 'deleted_account_user_missing'; end if;
  if p_user is null or p_user = v_sentinel then raise exception 'not_a_customer'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'not_found'; end if;
  if exists (select 1 from public.team_members where user_id = p_user)
     or exists (select 1 from public.agents where user_id = p_user) then
    raise exception 'staff_account';
  end if;
  if exists (select 1 from public.orders where (customer_id = p_user or ordered_by = p_user)
             and status in ('pending', 'packing', 'en_route')) then
    raise exception 'open_orders';
  end if;

  -- eOffice copies of this customer's platform orders keep name and phone; clear them first.
  update public.eoffice_quotes q
     set customer_name = 'Deleted account', customer_phone = '0000000', customer_email = null,
         delivery_address = null, dest_lat = round(q.dest_lat::numeric, 2)::double precision,
         dest_lng = round(q.dest_lng::numeric, 2)::double precision,
         notes = 'Platform order ' || upper(left(o.id::text, 8)) || '. Customer account deleted.',
         updated_at = now()
    from public.orders o
   where q.order_id = o.id and o.customer_id = p_user;

  update public.orders
     set customer_id = v_sentinel,
         ordered_by = case when ordered_by = p_user then null else ordered_by end,
         contact_name = null, contact_phone = null, contact_email = null,
         recipient_name = null, recipient_phone = null, recipient_email = null,
         delivery_address = null, special_instructions = null,
         dest_lat = round(dest_lat::numeric, 2)::double precision,
         dest_lng = round(dest_lng::numeric, 2)::double precision,
         shopper_lat = null, shopper_lng = null, shopper_accuracy_m = null, shopper_located_at = null
   where customer_id = p_user;
  get diagnostics v_orders = row_count;
  update public.orders set ordered_by = null where ordered_by = p_user;

  update public.checkout_payments
     set customer_id = v_sentinel, customer_name = 'Deleted account', customer_phone = '', customer_email = '',
         recipient_name = null, recipient_phone = null, delivery_address = null,
         dest_lat = round(dest_lat::numeric, 2)::double precision,
         dest_lng = round(dest_lng::numeric, 2)::double precision,
         shopper_lat = null, shopper_lng = null
   where customer_id = p_user;
  get diagnostics v_payments = row_count;
  update public.cash_order_requests set customer_id = v_sentinel where customer_id = p_user;
  update public.subscription_payments set user_id = v_sentinel where user_id = p_user;
  update public.audit_logs set actor_id = null where actor_id = p_user;
  update public.product_reviews set author_name = 'Former customer' where customer_id = p_user;
  update public.product_enquiries set author_name = 'Former customer' where customer_id = p_user;
  delete from public.contact_messages where customer_id = p_user;

  delete from auth.users where id = p_user;

  insert into public.account_deletions (source, orders_kept, payments_kept)
  values (case when p_source = 'web' then 'web' else 'app' end, v_orders, v_payments);
  return jsonb_build_object('orders_kept', v_orders, 'payments_kept', v_payments);
end;
$$;

revoke all on function public.close_customer_account(uuid, text) from public, anon, authenticated;
grant execute on function public.close_customer_account(uuid, text) to service_role;
