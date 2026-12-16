-- Product ripeness, custom-time delivery, dearer emergency delivery, and clearer selling units.

-- 1. Ripeness is its own option (bananas, avocados, mangoes...).
alter table public.catalog_products add column if not exists ripeness text;
alter table public.catalog_products drop constraint if exists catalog_products_ripeness_check;
alter table public.catalog_products add constraint catalog_products_ripeness_check
  check (ripeness is null or ripeness in ('ripe', 'ready_soon', 'green'));
update public.catalog_products set ripeness = 'ripe', variety = null where variety = 'Ripe';
update public.catalog_products set ripeness = 'green' where variety in ('Mshale', 'Mzuzu (plantain)');

-- 2. Selling units: leaves by the bunch, big vegetables by the head, fruit counted by the piece.
--    Only units whose quantity means the same thing are changed; prices stay as they are.
update public.catalog_products set unit = 'bunch' where unit = 'kg' and name in ('Amaranth leaves/ Mchicha- Essential', 'Chineese', 'Figiri');
update public.catalog_products set unit = 'head' where name in ('Cabbage, green', 'Cabbage, green- Premium', 'Chinese cabbage') or (name = 'Broccoli' and unit = 'bunch');
update public.catalog_products set unit = 'piece' where unit = 'head' and family_id in (
  select id from public.product_families where name in ('Apple', 'Avocado', 'Jackfruit', 'Papaya', 'Butternut squash'));
update public.catalog_products set unit = 'piece' where name in ('Sweet Melon', 'Papaya/ Papai Grade- A');

-- 3. Delivery rates. Emergency (any hour) is the dearest; custom time (07:00-19:00) costs less.
alter table public.platform_settings add column if not exists custom_delivery jsonb not null
  default '{"base_fee": 10000, "per_km": 1000, "per_kg": 150, "min_fee": 12000}'::jsonb;
update public.platform_settings
   set emergency_delivery = '{"base_fee": 30000, "per_km": 2500, "per_kg": 500, "min_fee": 35000}'::jsonb
 where id = 'primary' and emergency_delivery = '{"base_fee": 5000, "per_km": 800, "per_kg": 100, "min_fee": 5000}'::jsonb;

alter table public.orders add column if not exists requested_delivery_at timestamptz;
alter table public.checkout_payments add column if not exists requested_delivery_at timestamptz;

alter table public.orders drop constraint if exists orders_delivery_window_check;
alter table public.orders add constraint orders_delivery_window_check
  check (delivery_window = any (array['morning','evening','emergency','custom','12h','24h','48h','72h','7d','10d','14d']));
alter table public.checkout_payments drop constraint if exists checkout_payments_delivery_window_check;
alter table public.checkout_payments add constraint checkout_payments_delivery_window_check
  check (delivery_window = any (array['morning','evening','emergency','custom','12h','24h','48h','72h','7d','10d','14d']));

create or replace function public.rated_delivery_fee(p_rates jsonb, p_distance numeric, p_items jsonb) returns integer
language plpgsql stable security definer set search_path = public as $$
declare v_load numeric := 0; v_fee numeric;
begin
  if p_rates is null then raise exception 'Delivery rates are not configured'; end if;
  select coalesce(sum((item->>'qty')::numeric * public.unit_load_kg(p.unit)), 0) into v_load
    from jsonb_array_elements(p_items) item join public.products p on p.id = (item->>'product_id')::uuid;
  v_fee := coalesce((p_rates->>'base_fee')::numeric, 0)
         + coalesce((p_rates->>'per_km')::numeric, 0) * greatest(coalesce(p_distance, 0), 0)
         + coalesce((p_rates->>'per_kg')::numeric, 0) * v_load;
  v_fee := greatest(v_fee, coalesce((p_rates->>'min_fee')::numeric, 0));
  return (ceil(v_fee / 500) * 500)::integer;
end $$;
revoke all on function public.rated_delivery_fee(jsonb, numeric, jsonb) from public, anon, authenticated;

drop function if exists public.emergency_delivery_fee(numeric, jsonb);
create function public.emergency_delivery_fee(p_distance numeric, p_items jsonb) returns integer
language sql stable security definer set search_path = public as $$
  select public.rated_delivery_fee((select emergency_delivery from public.platform_settings where id = 'primary'), p_distance, p_items)
$$;
revoke all on function public.emergency_delivery_fee(numeric, jsonb) from public, anon, authenticated;

create or replace function public.custom_delivery_fee(p_distance numeric, p_items jsonb) returns integer
language sql stable security definer set search_path = public as $$
  select public.rated_delivery_fee((select custom_delivery from public.platform_settings where id = 'primary'), p_distance, p_items)
$$;
revoke all on function public.custom_delivery_fee(numeric, jsonb) from public, anon, authenticated;

-- A paid order takes the delivery time the shopper asked for when the payment settles.
create or replace function public.copy_requested_delivery_time() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.order_id is not null and old.order_id is null and new.requested_delivery_at is not null then
    update public.orders set requested_delivery_at = new.requested_delivery_at where id = new.order_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_copy_requested_delivery_time on public.checkout_payments;
create trigger trg_copy_requested_delivery_time after update of order_id on public.checkout_payments
  for each row execute function public.copy_requested_delivery_time();

-- Cash on delivery accepts custom-time delivery, priced by the same function.
create or replace function public.place_cash_on_delivery_order(p_customer uuid, p_request_key text, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision, p_delivery_window text, p_customer_name text, p_customer_email text, p_customer_phone text, p_recipient_name text, p_recipient_phone text, p_delivery_address text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
 v_order uuid; v_existing_customer uuid; v_item jsonb; v_product public.products%rowtype; v_expected_price integer; v_qty numeric; v_request_hash text; v_stored_request_hash text; v_configured_fee integer; v_distance_fee integer; v_expected_fee integer; v_settings public.platform_settings%rowtype;
begin
 if p_request_key is null or length(p_request_key)<16 or length(p_request_key)>120 then raise exception 'Invalid checkout request key'; end if;
 if p_mode not in ('retail','wholesale','bulk','mega_bulk') then raise exception 'Invalid order mode'; end if;
 select * into v_settings from public.platform_settings where id='primary';
 if not found then raise exception 'Delivery pricing is not configured'; end if;
 if p_delivery_window = 'emergency' then
  v_configured_fee:=public.emergency_delivery_fee(p_distance,p_items);
  v_distance_fee:=0;
 elsif p_delivery_window = 'custom' then
  v_configured_fee:=public.custom_delivery_fee(p_distance,p_items);
  v_distance_fee:=0;
 else
  if p_mode in ('retail','wholesale') then
   if p_delivery_window not in ('morning','evening') then raise exception 'Choose a morning or evening delivery window'; end if;
   v_configured_fee:=0;
  else
   if p_delivery_window not in ('12h','24h','48h','72h','7d','10d','14d') then raise exception 'Choose a valid bulk delivery timeframe'; end if;
   v_configured_fee:=(v_settings.delivery_option_fees->>p_delivery_window)::integer;
   if v_configured_fee is null or v_configured_fee<0 then raise exception 'This delivery option has not been configured'; end if;
  end if;
  v_distance_fee:=case when p_distance<=v_settings.free_radius_km then 0 when p_distance<=v_settings.mid_radius_km then v_settings.mid_fee else v_settings.far_fee end;
 end if;
 v_expected_fee:=v_distance_fee+v_configured_fee;
 if p_fee is distinct from v_expected_fee then raise exception 'The delivery charge has changed. Refresh checkout and try again.'; end if;
 if p_customer_name is null or p_customer_email is null or p_customer_phone is null then raise exception 'Delivery contact details are required'; end if;
 if (p_recipient_name is null)<>(p_recipient_phone is null) or (p_recipient_name is not null and length(trim(p_recipient_name)) not between 1 and 120) or (p_recipient_phone is not null and p_recipient_phone !~ '^\+[1-9][0-9]{7,14}$') then raise exception 'Invalid order recipient details'; end if;
 if p_delivery_address is not null and length(trim(p_delivery_address)) not between 1 and 500 then raise exception 'Invalid delivery address'; end if;
 v_request_hash:=encode(digest((jsonb_build_object('customer',p_customer,'mode',p_mode,'items',(select jsonb_agg((jsonb_build_object('product_id',item->>'product_id','qty',item->>'qty')||case when nullif(item->>'package','') is null then '{}'::jsonb else jsonb_build_object('package',item->>'package') end) order by ordinality) from jsonb_array_elements(p_items) with ordinality as entries(item,ordinality)),'lat',p_lat,'lng',p_lng,'delivery_window',p_delivery_window,'name',p_customer_name,'email',p_customer_email,'phone',p_customer_phone)||case when p_recipient_name is null and p_recipient_phone is null and p_delivery_address is null then '{}'::jsonb else jsonb_build_object('recipient_name',p_recipient_name,'recipient_phone',p_recipient_phone,'delivery_address',p_delivery_address) end)::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_request_key,0));
 select customer_id,request_hash,order_id into v_existing_customer,v_stored_request_hash,v_order from public.cash_order_requests where request_key=p_request_key for update;
 if found then
  if v_existing_customer<>p_customer then raise exception 'Checkout request belongs to another customer'; end if;
  if v_stored_request_hash is distinct from v_request_hash then raise exception 'Checkout request key was reused with different order details'; end if;
  if v_order is not null then return v_order; end if;
 else
  insert into public.cash_order_requests(request_key,customer_id,request_hash) values(p_request_key,p_customer,v_request_hash);
 end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
  select * into v_product from public.products where id=(v_item->>'product_id')::uuid for update;
  if not found or not v_product.active then raise exception 'One or more items are no longer available'; end if;
  v_qty:=(v_item->>'qty')::numeric;
  if v_product.stock<v_qty then raise exception 'Not enough stock for %',v_product.name; end if;
  if p_mode='wholesale' and v_qty<v_product.wholesale_min_qty then raise exception 'Wholesale minimum for % is %',v_product.name,v_product.wholesale_min_qty; end if;
  v_expected_price:=public.package_unit_price(public.volume_unit_price(v_qty,v_product.wholesale_min_qty,v_product.retail_price,v_product.wholesale_price,v_product.bulk_price,v_product.mega_bulk_price,p_mode),nullif(v_item->>'package',''));
  if v_expected_price is null or (v_item->>'unit_price')::integer is distinct from v_expected_price then raise exception 'The price or order mode changed. Refresh checkout and try again.'; end if;
 end loop;
 v_order:=public.place_paid_order(p_customer,p_mode,p_items,p_fee,p_distance,p_lat,p_lng);
 update public.orders set delivery_window=p_delivery_window,delivery_speed_fee=v_configured_fee,payment_method='cash_on_delivery',contact_name=p_customer_name,contact_email=p_customer_email,contact_phone=p_customer_phone,recipient_name=p_recipient_name,recipient_phone=p_recipient_phone,delivery_address=p_delivery_address where id=v_order;
 update public.cash_order_requests set order_id=v_order where request_key=p_request_key;
 return v_order;
end; $function$;
