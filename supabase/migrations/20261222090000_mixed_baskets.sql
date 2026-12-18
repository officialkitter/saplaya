-- Mixed baskets: retail, wholesale, bulk and mega-bulk lines in one order.
-- Each line is priced at its own quantity tier, exactly as the API prices it (backend/src/storefront.ts
-- priceForQuantity), and the highest tier only decides the delivery options. Before this, a basket whose
-- top tier was wholesale rejected every smaller line ("Wholesale minimum for ...") and priced retail-size
-- lines at the wholesale price, so mixed orders failed at the last step.

-- Per-line price. p_mode is kept for callers but no longer changes a line's price.
-- Missing or zero tier prices fall back to the tier below, like the API.
create or replace function public.volume_unit_price(
  p_qty numeric, p_wholesale_min_qty integer, p_retail_price integer, p_wholesale_price integer,
  p_bulk_price integer, p_mega_bulk_price integer, p_mode text
) returns integer
language sql
immutable
set search_path to 'public'
as $$
  with prices as (
    select
      greatest(coalesce(p_wholesale_min_qty, 1), 1)::numeric as min_qty,
      nullif(greatest(coalesce(p_retail_price, 0), 0), 0) as retail,
      coalesce(nullif(greatest(coalesce(p_wholesale_price, 0), 0), 0), nullif(greatest(coalesce(p_retail_price, 0), 0), 0)) as wholesale
  ), tiers as (
    select min_qty, retail, wholesale,
      coalesce(nullif(greatest(coalesce(p_bulk_price, 0), 0), 0), wholesale) as bulk
    from prices
  )
  select case
    when p_qty >= min_qty * 100 then coalesce(nullif(greatest(coalesce(p_mega_bulk_price, 0), 0), 0), bulk)
    when p_qty >= min_qty * 10 then bulk
    when p_qty >= min_qty then wholesale
    else retail
  end
  from tiers
$$;

create or replace function public.place_paid_order(p_customer uuid, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_order uuid;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_supplier_order uuid;
  v_price integer;
  v_subtotal integer := 0;
  v_qty numeric;
  v_min numeric;
  v_expected_mode text := 'retail';
  v_package text;
begin
  if p_mode not in ('retail', 'wholesale', 'bulk', 'mega_bulk') then
    raise exception 'Invalid order mode';
  end if;

  insert into public.orders (customer_id, mode, subtotal, delivery_fee, distance_km, dest_lat, dest_lng)
  values (p_customer, p_mode, 0, p_fee, p_distance, p_lat, p_lng)
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from public.products
    where id = (v_item->>'product_id')::uuid for update;
    v_qty := (v_item->>'qty')::numeric;
    if not found or not v_prod.active or v_prod.stock < v_qty then
      raise exception 'Not enough stock for %', coalesce(v_prod.name, 'item');
    end if;
    v_min := greatest(coalesce(v_prod.wholesale_min_qty, 1), 1);
    if v_qty >= v_min * 100 then
      v_expected_mode := 'mega_bulk';
    elsif v_qty >= v_min * 10 and v_expected_mode <> 'mega_bulk' then
      v_expected_mode := 'bulk';
    elsif v_qty >= v_min and v_expected_mode = 'retail' then
      v_expected_mode := 'wholesale';
    end if;
    v_package := nullif(v_item->>'package', '');
    v_price := public.package_unit_price(public.volume_unit_price(
      v_qty, v_prod.wholesale_min_qty, v_prod.retail_price, v_prod.wholesale_price,
      v_prod.bulk_price, v_prod.mega_bulk_price, p_mode
    ), v_package, v_prod.id);
    if v_price is null then raise exception 'A volume price is not configured for %', v_prod.name; end if;
    if (v_item->>'unit_price')::integer is distinct from v_price then
      raise exception 'The price for % has changed. Refresh your basket and try again.', v_prod.name;
    end if;

    v_subtotal := v_subtotal + round(v_price * v_qty);
    insert into public.supplier_orders (order_id, supplier_id)
    values (v_order, v_prod.supplier_id)
    on conflict (order_id, supplier_id) do update set updated_at = now()
    returning id into v_supplier_order;
    insert into public.order_items (order_id, supplier_order_id, product_id, supplier_id, qty, unit_price, package)
    values (v_order, v_supplier_order, v_prod.id, v_prod.supplier_id, v_qty, v_price, v_package);
    update public.products set stock = stock - v_qty where id = v_prod.id;
    insert into public.inventory_movements (supplier_id, product_id, order_id, kind, qty_change, stock_after)
    values (v_prod.supplier_id, v_prod.id, v_order, 'sale', -v_qty, v_prod.stock - v_qty);
  end loop;

  if p_mode = 'wholesale' and v_expected_mode = 'retail' then v_expected_mode := 'wholesale'; end if;
  if p_mode <> v_expected_mode then
    raise exception 'Order mode does not match the basket quantities; refresh checkout.';
  end if;
  update public.orders set subtotal = v_subtotal where id = v_order;
  return v_order;
end;
$function$;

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
  v_expected_price:=public.package_unit_price(public.volume_unit_price(v_qty,v_product.wholesale_min_qty,v_product.retail_price,v_product.wholesale_price,v_product.bulk_price,v_product.mega_bulk_price,p_mode),nullif(v_item->>'package',''),v_product.id);
  if v_expected_price is null or (v_item->>'unit_price')::integer is distinct from v_expected_price then raise exception 'The price or order mode changed. Refresh checkout and try again.'; end if;
 end loop;
 v_order:=public.place_paid_order(p_customer,p_mode,p_items,p_fee,p_distance,p_lat,p_lng);
 update public.orders set delivery_window=p_delivery_window,delivery_speed_fee=v_configured_fee,payment_method='cash_on_delivery',contact_name=p_customer_name,contact_email=p_customer_email,contact_phone=p_customer_phone,recipient_name=p_recipient_name,recipient_phone=p_recipient_phone,delivery_address=p_delivery_address where id=v_order;
 update public.cash_order_requests set order_id=v_order where request_key=p_request_key;
 return v_order;
end; $function$;
