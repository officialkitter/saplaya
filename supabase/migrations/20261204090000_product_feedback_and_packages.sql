-- Product reviews, "Dukuduku" enquiries, and packaging options (Essential / Classic / Premium).
-- Additive only: new tables, new columns with defaults. Nothing existing is changed or removed.

-- Reviews: public once posted (after API spam checks); staff can hide any review.
create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  catalog_product_id uuid,
  customer_id uuid references auth.users(id) on delete set null,
  author_name text not null check (char_length(author_name) between 2 and 60),
  rating smallint not null check (rating between 1 and 5),
  body text not null check (char_length(body) between 3 and 1000),
  ip_hash text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists product_reviews_product_idx on public.product_reviews (product_id, created_at desc) where not hidden;
create index if not exists product_reviews_catalog_idx on public.product_reviews (catalog_product_id, created_at desc) where not hidden;
create index if not exists product_reviews_recent_idx on public.product_reviews (created_at desc) where not hidden;

-- Enquiries ("Dukuduku"): questions about a product; staff answer or hide them.
create table if not exists public.product_enquiries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  catalog_product_id uuid,
  customer_id uuid references auth.users(id) on delete set null,
  author_name text not null check (char_length(author_name) between 2 and 60),
  question text not null check (char_length(question) between 3 and 600),
  answer text check (answer is null or char_length(answer) between 1 and 1000),
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  ip_hash text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists product_enquiries_product_idx on public.product_enquiries (product_id, created_at desc) where not hidden;
create index if not exists product_enquiries_catalog_idx on public.product_enquiries (catalog_product_id, created_at desc) where not hidden;

-- Only the API (service role) reads and writes these tables; no client policies.
alter table public.product_reviews enable row level security;
alter table public.product_enquiries enable row level security;
revoke all on public.product_reviews from anon, authenticated;
revoke all on public.product_enquiries from anon, authenticated;

-- Package add-ons as a percentage of the unit price. Essential is the normal price.
alter table public.platform_settings
  add column if not exists package_percentages jsonb not null
  default '{"essential": 0, "classic": 5, "premium": 12}'::jsonb;

-- The package chosen for each order line (null for orders placed before packages existed).
alter table public.order_items
  add column if not exists package text
  check (package is null or package in ('essential', 'classic', 'premium'));

-- Package pricing. Essential is always the normal price; Classic and Premium add the
-- percentage staff set in platform_settings.package_percentages (whole numbers, 0-100).
create or replace function public.package_unit_price(p_base integer, p_package text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pct numeric;
begin
  if p_base is null then return null; end if;
  if p_package is null or p_package = 'essential' then return p_base; end if;
  if p_package not in ('classic', 'premium') then
    raise exception 'Unknown package %', p_package;
  end if;
  select (package_percentages->>p_package)::numeric into v_pct
    from public.platform_settings where id = 'primary';
  v_pct := coalesce(v_pct, case p_package when 'classic' then 5 else 12 end);
  if v_pct < 0 or v_pct > 100 then raise exception 'Package percentage is out of range'; end if;
  return round(p_base::numeric * (100 + v_pct) / 100)::integer;
end;
$$;
revoke all on function public.package_unit_price(integer, text) from public, anon, authenticated;
grant execute on function public.package_unit_price(integer, text) to service_role;

-- Order placement: unchanged except that each line may carry a package, which is
-- priced by package_unit_price and stored on order_items. Lines without a package
-- price and hash exactly as before.
CREATE OR REPLACE FUNCTION public.place_paid_order(p_customer uuid, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order uuid;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_supplier_order uuid;
  v_price integer;
  v_subtotal integer := 0;
  v_qty numeric;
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
    if p_mode = 'wholesale' and v_qty < v_prod.wholesale_min_qty then
      raise exception 'Wholesale minimum for % is %', v_prod.name, v_prod.wholesale_min_qty;
    end if;
    if v_qty >= v_prod.wholesale_min_qty::numeric * 100 then
      v_expected_mode := 'mega_bulk';
    elsif v_qty >= v_prod.wholesale_min_qty::numeric * 10 and v_expected_mode <> 'mega_bulk' then
      v_expected_mode := 'bulk';
    elsif v_qty >= v_prod.wholesale_min_qty and v_expected_mode = 'retail' then
      v_expected_mode := 'wholesale';
    end if;
    v_package := nullif(v_item->>'package', '');
    v_price := public.package_unit_price(public.volume_unit_price(
      v_qty, v_prod.wholesale_min_qty, v_prod.retail_price, v_prod.wholesale_price,
      v_prod.bulk_price, v_prod.mega_bulk_price, p_mode
    ), v_package);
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

CREATE OR REPLACE FUNCTION public.place_cash_on_delivery_order(p_customer uuid, p_request_key text, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision, p_delivery_window text, p_customer_name text, p_customer_email text, p_customer_phone text, p_recipient_name text, p_recipient_phone text, p_delivery_address text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
 v_order uuid; v_existing_customer uuid; v_item jsonb; v_product public.products%rowtype; v_expected_price integer; v_qty numeric; v_request_hash text; v_stored_request_hash text; v_configured_fee integer; v_distance_fee integer; v_expected_fee integer; v_settings public.platform_settings%rowtype;
begin
 if p_request_key is null or length(p_request_key)<16 or length(p_request_key)>120 then raise exception 'Invalid checkout request key'; end if;
 if p_mode not in ('retail','wholesale','bulk','mega_bulk') then raise exception 'Invalid order mode'; end if;
 if p_mode in ('retail','wholesale') then
  if p_delivery_window not in ('morning','evening') then raise exception 'Choose a morning or evening delivery window'; end if;
  v_configured_fee:=0;
 else
  if p_delivery_window not in ('12h','24h','48h','72h','7d','10d','14d') then raise exception 'Choose a valid bulk delivery timeframe'; end if;
  select * into v_settings from public.platform_settings where id='primary';
  if not found then raise exception 'Delivery pricing is not configured'; end if;
  v_configured_fee:=(v_settings.delivery_option_fees->>p_delivery_window)::integer;
  if v_configured_fee is null or v_configured_fee<0 then raise exception 'This delivery option has not been configured'; end if;
 end if;
 select * into v_settings from public.platform_settings where id='primary';
 if not found then raise exception 'Delivery pricing is not configured'; end if;
 v_distance_fee:=case when p_distance<=v_settings.free_radius_km then 0 when p_distance<=v_settings.mid_radius_km then v_settings.mid_fee else v_settings.far_fee end;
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
