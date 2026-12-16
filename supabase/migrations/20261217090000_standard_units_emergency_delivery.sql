-- Standard selling units, "Pack" wording, order line unit snapshots and emergency delivery.

-- 1. Keep the unit each order line was sold in, so past orders read the same after units change.
alter table public.order_items add column if not exists unit text;
update public.order_items oi set unit = p.unit from public.products p where p.id = oi.product_id and oi.unit is null;

create or replace function public.snapshot_order_item_unit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.unit is null then
    select unit into new.unit from public.products where id = new.product_id;
  end if;
  return new;
end $$;

drop trigger if exists trg_snapshot_order_item_unit on public.order_items;
create trigger trg_snapshot_order_item_unit before insert on public.order_items
  for each row execute function public.snapshot_order_item_unit();

-- 2. Convert listings sold in mixed units ("1/2kg", "3 Pieces", "2pct") to one recognised unit.
--    factor = how many new units one old unit holds. Prices are per new unit, rounded up so a
--    former pack never costs less than before; stock and minimums scale with the factor.
create temporary table unit_map (old_unit text primary key, new_unit text not null, factor numeric not null) on commit drop;
insert into unit_map values
  ('1/2kg', 'kg', 0.5), ('1/4 kg', 'kg', 0.25), ('100g', 'kg', 0.1), ('Kg', 'kg', 1),
  ('3 pieces', 'piece', 3), ('3 Pieces', 'piece', 3), ('4 pieces', 'piece', 4), ('4 Pieces', 'piece', 4),
  ('5 pieces', 'piece', 5), ('5 Pieces', 'piece', 5), ('10 pieces', 'piece', 10), ('10 Pieces', 'piece', 10),
  ('5 Heads', 'piece', 5), ('2 Head', 'piece', 2), ('7 heads', 'head', 7),
  ('2pct', 'packet', 2), ('2 pct', 'packet', 2), ('1 packet', 'packet', 1),
  ('Piece', 'piece', 1), ('Peace', 'piece', 1), ('Head', 'head', 1), ('Heads', 'head', 1),
  ('Bunch', 'bunch', 1), ('Bucket', 'bucket', 1), ('Buckets', 'bucket', 1), ('Pack', 'pack', 1), ('L', 'litre', 1);

-- Farm stock first (the catalog update below copies unit and prices to the listings).
update public.products p
   set stock = round(p.stock * m.factor, 3),
       low_stock_at = case when p.low_stock_at is null then null else round(p.low_stock_at * m.factor, 3) end
  from public.catalog_products c join unit_map m on m.old_unit = c.unit
 where p.catalog_product_id = c.id and m.factor <> 1;

update public.catalog_products c
   set unit = m.new_unit,
       retail_price = ceil(c.retail_price / m.factor)::integer,
       wholesale_min_qty = greatest(1, round(c.wholesale_min_qty * m.factor))::integer,
       min_order_qty = case when c.min_order_qty is null then null else round(c.min_order_qty * m.factor, 3) end,
       pack_options = case
         when m.factor > 1 and c.pack_options is null then jsonb_build_array(
           jsonb_build_object('label', 'Pack of ' || m.factor::integer, 'qty', m.factor::integer, 'kind', 'bundle'),
           jsonb_build_object('label', 'Pack of ' || (m.factor * 2)::integer, 'qty', (m.factor * 2)::integer, 'kind', 'bundle'))
         else c.pack_options end
  from unit_map m
 where m.old_unit = c.unit;

-- Listings without a catalog link (none today) keep their own unit tidy.
update public.products p set unit = m.new_unit from unit_map m where p.unit = m.old_unit and m.factor = 1 and p.catalog_product_id is null;

-- 3. "Pack" instead of "Fungu" in pack names.
update public.catalog_products
   set pack_options = (
     select jsonb_agg(case when option->>'label' ilike 'fungu%'
       then jsonb_set(option, '{label}', to_jsonb(regexp_replace(option->>'label', '^fungu', 'Pack', 'i')))
       else option end order by ordinality)
     from jsonb_array_elements(pack_options) with ordinality as entries(option, ordinality))
 where pack_options::text ilike '%fungu%';

-- 4. Emergency delivery: any time, priced from distance and load. Rates are private to staff.
alter table public.platform_settings add column if not exists emergency_delivery jsonb not null
  default '{"base_fee": 5000, "per_km": 800, "per_kg": 100, "min_fee": 5000}'::jsonb;

alter table public.orders drop constraint if exists orders_delivery_window_check;
alter table public.orders add constraint orders_delivery_window_check
  check (delivery_window = any (array['morning','evening','emergency','12h','24h','48h','72h','7d','10d','14d']));
alter table public.checkout_payments drop constraint if exists checkout_payments_delivery_window_check;
alter table public.checkout_payments add constraint checkout_payments_delivery_window_check
  check (delivery_window = any (array['morning','evening','emergency','12h','24h','48h','72h','7d','10d','14d']));

-- Approximate load in kg per selling unit, used only for the emergency charge.
create or replace function public.unit_load_kg(p_unit text) returns numeric
language sql immutable as $$
  select case lower(btrim(coalesce(p_unit, '')))
    when 'kg' then 1 when 'litre' then 1 when 'bucket' then 20 when 'head' then 1
    when 'bunch' then 0.5 when 'pack' then 0.5 when 'packet' then 0.5
    when 'piece' then 0.3 when 'cob' then 0.3 else 1 end
$$;

create or replace function public.emergency_delivery_fee(p_distance numeric, p_items jsonb) returns integer
language plpgsql stable security definer set search_path = public as $$
declare
  v_rates jsonb; v_load numeric := 0; v_fee numeric;
begin
  select emergency_delivery into v_rates from public.platform_settings where id = 'primary';
  if v_rates is null then raise exception 'Emergency delivery is not configured'; end if;
  select coalesce(sum((item->>'qty')::numeric * public.unit_load_kg(p.unit)), 0) into v_load
    from jsonb_array_elements(p_items) item join public.products p on p.id = (item->>'product_id')::uuid;
  v_fee := coalesce((v_rates->>'base_fee')::numeric, 0)
         + coalesce((v_rates->>'per_km')::numeric, 0) * greatest(coalesce(p_distance, 0), 0)
         + coalesce((v_rates->>'per_kg')::numeric, 0) * v_load;
  v_fee := greatest(v_fee, coalesce((v_rates->>'min_fee')::numeric, 0));
  return (ceil(v_fee / 500) * 500)::integer;
end $$;
revoke all on function public.emergency_delivery_fee(numeric, jsonb) from public, anon, authenticated;

-- Cash on delivery accepts emergency delivery; the charge is checked against the same formula.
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
