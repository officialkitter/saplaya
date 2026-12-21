-- Online pricing, promo codes and order locations.
--
-- 1. Store price vs online price. The price an admin enters is the store price: the eOffice,
--    the point of sale and orders the team places for a customer use it as it is. The website
--    and the app sell at the online price: the store price with the platform markup (10% by
--    default), any seasonal market adjustment and any running offer, rounded UP to a clean
--    step (100 TZS by default), so prices read 1,100 and never 1,034.
--    The backend marks each online order line with "price_channel": "online"; lines without
--    it keep the store price, so payments started before this migration still complete.
-- 2. Promo codes with limits, checked again inside the order transaction.
-- 3. Each order keeps where it goes (destination pin) and where the shopper was when they
--    ordered, so the team can reach both.
-- 4. The eOffice mirror carries the promo discount and no longer counts the delivery speed
--    fee twice (orders.delivery_fee already includes it).
--
-- Additive only: no column, row or price is removed.

-- 1. Online pricing settings -------------------------------------------------------------

alter table public.platform_settings
  add column if not exists online_pricing jsonb not null default
    '{"markup":{"enabled":true,"percent":10},"round":{"enabled":true,"to":100},"season":{"enabled":false,"percent":0,"categories":{},"note":""},"offer":{"enabled":false,"percent":0,"label":"","categories":[],"starts_at":null,"ends_at":null}}'::jsonb;

do $$ begin
  alter table public.platform_settings
    add constraint platform_settings_online_pricing_check check (jsonb_typeof(online_pricing) = 'object');
exception when duplicate_object then null; end $$;

comment on column public.platform_settings.online_pricing is
  'Website and app pricing over the store price: markup, rounding step, seasonal adjustment (overall and per category) and offer.';

-- The online price of one unit. Same arithmetic as backend/src/pricing.ts (whole numbers
-- only, so both sides always agree): percentages carry at most one decimal place.
create or replace function public.online_unit_price(p_price integer, p_category text default null)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
  v_markup numeric := 0;
  v_season numeric := 0;
  v_offer numeric := 0;
  v_step integer := 100;
  v_round boolean := true;
  v_num numeric;
  v_now timestamptz := now();
begin
  if p_price is null then return null; end if;
  select online_pricing into v from public.platform_settings where id = 'primary';
  if v is null then return p_price; end if;

  if coalesce((v #>> '{markup,enabled}')::boolean, false) then
    v_markup := least(greatest(coalesce((v #>> '{markup,percent}')::numeric, 0), 0), 100);
  end if;
  if coalesce((v #>> '{season,enabled}')::boolean, false) then
    v_season := coalesce((v #>> '{season,percent}')::numeric, 0)
      + coalesce((v -> 'season' -> 'categories' ->> coalesce(p_category, ''))::numeric, 0);
    v_season := least(greatest(v_season, -50), 200);
  end if;
  if coalesce((v #>> '{offer,enabled}')::boolean, false)
     and (nullif(v #>> '{offer,starts_at}', '') is null or (v #>> '{offer,starts_at}')::timestamptz <= v_now)
     and (nullif(v #>> '{offer,ends_at}', '') is null or (v #>> '{offer,ends_at}')::timestamptz > v_now)
     and (jsonb_array_length(coalesce(v -> 'offer' -> 'categories', '[]'::jsonb)) = 0
          or (v -> 'offer' -> 'categories') ? coalesce(p_category, '')) then
    v_offer := least(greatest(coalesce((v #>> '{offer,percent}')::numeric, 0), 0), 90);
  end if;
  v_round := coalesce((v #>> '{round,enabled}')::boolean, true);
  v_step := coalesce((v #>> '{round,to}')::integer, 100);
  if v_step not in (50, 100, 500, 1000) then v_step := 100; end if;

  -- Tenths of a percent, so every factor is a whole number.
  v_num := p_price::numeric
    * (1000 + round(v_markup * 10))
    * (1000 + round(v_season * 10))
    * (1000 - round(v_offer * 10));
  if v_round then
    return greatest(v_step, ceil(v_num / (1000000000::numeric * v_step)) * v_step)::integer;
  end if;
  return greatest(1, round(v_num / 1000000000::numeric))::integer;
end;
$$;

revoke all on function public.online_unit_price(integer, text) from public, anon, authenticated;
grant execute on function public.online_unit_price(integer, text) to service_role;

-- 2. Order columns -----------------------------------------------------------------------

alter table public.orders
  add column if not exists discount integer not null default 0,
  add column if not exists promo_code text,
  add column if not exists price_channel text,
  add column if not exists shopper_lat double precision,
  add column if not exists shopper_lng double precision,
  add column if not exists shopper_accuracy_m numeric,
  add column if not exists shopper_located_at timestamptz;

do $$ begin
  alter table public.orders add constraint orders_discount_check check (discount >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_price_channel_check check (price_channel is null or price_channel in ('online', 'office'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_shopper_pin_check check (
    (shopper_lat is null) = (shopper_lng is null)
    and (shopper_lat is null or (shopper_lat between -90 and 90 and shopper_lng between -180 and 180)));
exception when duplicate_object then null; end $$;

comment on column public.orders.discount is 'Promo discount taken off subtotal + delivery fee. Amount due = subtotal + delivery_fee - discount.';
comment on column public.orders.price_channel is 'online: website/app prices (markup and rounding). office: store prices (team-placed). Null: before online pricing.';
comment on column public.orders.shopper_lat is 'Where the shopper''s device was when the order was placed (may differ from the destination).';

alter table public.checkout_payments
  add column if not exists discount integer not null default 0,
  add column if not exists promo_code text,
  add column if not exists price_channel text,
  add column if not exists shopper_lat double precision,
  add column if not exists shopper_lng double precision,
  add column if not exists shopper_accuracy_m numeric;

do $$ begin
  alter table public.checkout_payments add constraint checkout_payments_discount_check check (discount >= 0);
exception when duplicate_object then null; end $$;

-- 3. Promo codes -------------------------------------------------------------------------

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  title text not null,
  notes text,
  kind text not null check (kind in ('percent', 'amount', 'free_delivery')),
  value integer not null default 0 check (value >= 0),
  max_discount integer check (max_discount is null or max_discount > 0),
  min_subtotal integer not null default 0 check (min_subtotal >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  per_customer_limit integer not null default 1 check (per_customer_limit > 0),
  first_order_only boolean not null default false,
  channels text[] not null default '{web,app}',
  active boolean not null default true,
  uses_count integer not null default 0,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promo_codes_code_format check (code ~ '^[A-Z0-9]{3,20}$'),
  constraint promo_codes_percent_range check (kind <> 'percent' or value between 1 and 90),
  constraint promo_codes_amount_positive check (kind <> 'amount' or value > 0),
  constraint promo_codes_window check (ends_at is null or starts_at is null or ends_at > starts_at),
  constraint promo_codes_channels check (channels <@ array['web', 'app', 'assisted']::text[] and cardinality(channels) > 0)
);
create unique index if not exists promo_codes_code_key on public.promo_codes (code);

create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promo_codes(id),
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid,
  phone text,
  discount integer not null check (discount >= 0),
  created_at timestamptz not null default now()
);
create unique index if not exists promo_redemptions_order_key on public.promo_redemptions (order_id);
create index if not exists promo_redemptions_promo_idx on public.promo_redemptions (promo_id);
create index if not exists promo_redemptions_customer_idx on public.promo_redemptions (customer_id);
create index if not exists promo_redemptions_phone_idx on public.promo_redemptions (phone);

alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_codes, public.promo_redemptions from anon, authenticated;

-- What a code takes off this basket, or why it can't be used. Never raises for a bad code.
-- Discounts are rounded DOWN to 100 TZS so totals stay round.
create or replace function public.promo_evaluate(
  p_code text, p_customer uuid, p_phone text, p_subtotal integer, p_fee integer, p_source text,
  p_exclude_order uuid default null, p_lock boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.promo_codes%rowtype;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_used integer;
  v_mine integer;
  v_previous integer;
  v_discount integer;
begin
  if v_code !~ '^[A-Z0-9]{3,20}$' then
    return jsonb_build_object('ok', false, 'reason', 'That code doesn''t look right. Check the letters and numbers.');
  end if;
  if p_lock then
    select * into v from public.promo_codes where code = v_code for update;
  else
    select * into v from public.promo_codes where code = v_code;
  end if;
  if not found or not v.active then
    return jsonb_build_object('ok', false, 'reason', 'This code is not valid.');
  end if;
  if v.starts_at is not null and v.starts_at > now() then
    return jsonb_build_object('ok', false, 'reason', 'This code is not active yet.');
  end if;
  if v.ends_at is not null and v.ends_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'This code has expired.');
  end if;
  if not (coalesce(p_source, 'web') = any (v.channels)) then
    return jsonb_build_object('ok', false, 'reason', 'This code can''t be used here.');
  end if;
  if coalesce(p_subtotal, 0) < v.min_subtotal then
    return jsonb_build_object('ok', false, 'reason',
      'Add ' || to_char(v.min_subtotal - coalesce(p_subtotal, 0), 'FM999,999,999') || ' TZS more to use this code.');
  end if;

  -- Redemptions on cancelled orders give the use back.
  select count(*) into v_used
    from public.promo_redemptions r join public.orders o on o.id = r.order_id
   where r.promo_id = v.id and o.status <> 'cancelled' and r.order_id is distinct from p_exclude_order;
  if v.max_uses is not null and v_used >= v.max_uses then
    return jsonb_build_object('ok', false, 'reason', 'This code has been fully used.');
  end if;
  select count(*) into v_mine
    from public.promo_redemptions r join public.orders o on o.id = r.order_id
   where r.promo_id = v.id and o.status <> 'cancelled' and r.order_id is distinct from p_exclude_order
     and ((p_customer is not null and r.customer_id = p_customer) or (v_phone is not null and r.phone = v_phone));
  if v_mine >= v.per_customer_limit then
    return jsonb_build_object('ok', false, 'reason', 'You have already used this code.');
  end if;
  if v.first_order_only then
    select count(*) into v_previous from public.orders o
     where o.status <> 'cancelled' and o.id is distinct from p_exclude_order
       and ((p_customer is not null and o.customer_id = p_customer)
         or (v_phone is not null and regexp_replace(coalesce(o.contact_phone, ''), '[^0-9+]', '', 'g') = v_phone));
    if v_previous > 0 then
      return jsonb_build_object('ok', false, 'reason', 'This code is for a first order only.');
    end if;
  end if;

  v_discount := case v.kind
    when 'percent' then floor(coalesce(p_subtotal, 0)::numeric * v.value / 100 / 100) * 100
    when 'amount' then least(v.value, coalesce(p_subtotal, 0))
    else coalesce(p_fee, 0) end;
  if v.max_discount is not null then v_discount := least(v_discount, v.max_discount); end if;
  v_discount := greatest(0, least(v_discount, coalesce(p_subtotal, 0) + coalesce(p_fee, 0)));
  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'reason',
      case when v.kind = 'free_delivery' then 'Delivery is already free for this order.' else 'This code takes nothing off this basket.' end);
  end if;
  return jsonb_build_object('ok', true, 'promo_id', v.id, 'code', v.code, 'title', v.title, 'kind', v.kind, 'discount', v_discount);
end;
$$;

-- Attach a code to a placed order, inside the order's transaction. p_forced keeps the
-- discount a customer already paid with (online payments), even if a limit was reached since.
create or replace function public.redeem_promo(p_order uuid, p_code text, p_source text, p_forced integer default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_eval jsonb;
  v_promo uuid;
  v_discount integer;
  v_existing integer;
  v_phone text;
begin
  select discount into v_existing from public.promo_redemptions where order_id = p_order;
  if found then return v_existing; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  v_phone := nullif(regexp_replace(coalesce(o.contact_phone, ''), '[^0-9+]', '', 'g'), '');
  v_eval := public.promo_evaluate(p_code, o.customer_id, v_phone, o.subtotal, o.delivery_fee, p_source, o.id, true);
  if p_forced is null then
    if not coalesce((v_eval ->> 'ok')::boolean, false) then
      raise exception 'Promo code: %', v_eval ->> 'reason' using errcode = '22023';
    end if;
    v_discount := (v_eval ->> 'discount')::integer;
    v_promo := (v_eval ->> 'promo_id')::uuid;
  else
    v_discount := greatest(0, least(p_forced, o.subtotal + o.delivery_fee));
    select id into v_promo from public.promo_codes where code = upper(btrim(p_code));
    if v_promo is null then raise exception 'Promo code not found' using errcode = 'P0002'; end if;
  end if;
  insert into public.promo_redemptions (promo_id, order_id, customer_id, phone, discount)
  values (v_promo, p_order, o.customer_id, v_phone, v_discount);
  update public.promo_codes set uses_count = uses_count + 1, updated_at = now() where id = v_promo;
  update public.orders set discount = v_discount, promo_code = upper(btrim(p_code)) where id = p_order;
  return v_discount;
end;
$$;

-- 4. Order placement with online prices --------------------------------------------------

create or replace function public.place_paid_order(p_customer uuid, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
    if v_item->>'price_channel' = 'online' then
      v_price := public.online_unit_price(v_price, v_prod.category);
    end if;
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
  update public.orders
     set subtotal = v_subtotal,
         price_channel = case when p_items -> 0 ->> 'price_channel' in ('online', 'office') then p_items -> 0 ->> 'price_channel' end
   where id = v_order;
  return v_order;
end;
$$;

create or replace function public.place_cash_on_delivery_order(p_customer uuid, p_request_key text, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision, p_delivery_window text, p_customer_name text, p_customer_email text, p_customer_phone text, p_recipient_name text, p_recipient_phone text, p_delivery_address text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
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
  if v_item->>'price_channel' = 'online' then v_expected_price:=public.online_unit_price(v_expected_price, v_product.category); end if;
  if v_expected_price is null or (v_item->>'unit_price')::integer is distinct from v_expected_price then raise exception 'The price or order mode changed. Refresh checkout and try again.'; end if;
 end loop;
 v_order:=public.place_paid_order(p_customer,p_mode,p_items,p_fee,p_distance,p_lat,p_lng);
 update public.orders set delivery_window=p_delivery_window,delivery_speed_fee=v_configured_fee,payment_method='cash_on_delivery',contact_name=p_customer_name,contact_email=p_customer_email,contact_phone=p_customer_phone,recipient_name=p_recipient_name,recipient_phone=p_recipient_phone,delivery_address=p_delivery_address where id=v_order;
 update public.cash_order_requests set order_id=v_order where request_key=p_request_key;
 return v_order;
end; $$;

-- Cash on delivery with a promo code and the shopper's pin, in one transaction: if the
-- code can't be used, nothing is placed.
create or replace function public.place_cash_order_v2(p_customer uuid, p_request_key text, p_mode text, p_items jsonb, p_fee integer, p_distance numeric, p_lat double precision, p_lng double precision, p_delivery_window text, p_customer_name text, p_customer_email text, p_customer_phone text, p_recipient_name text, p_recipient_phone text, p_delivery_address text, p_promo_code text, p_source text, p_shopper jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid;
begin
  v_order := public.place_cash_on_delivery_order(p_customer, p_request_key, p_mode, p_items, p_fee, p_distance, p_lat, p_lng,
    p_delivery_window, p_customer_name, p_customer_email, p_customer_phone, p_recipient_name, p_recipient_phone, p_delivery_address);
  perform public.save_shopper_pin(v_order, p_shopper);
  if nullif(btrim(coalesce(p_promo_code, '')), '') is not null then
    perform public.redeem_promo(v_order, p_promo_code, p_source, null);
  end if;
  return v_order;
end;
$$;

create or replace function public.save_shopper_pin(p_order uuid, p_shopper jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lat double precision := (p_shopper ->> 'lat')::double precision;
  v_lng double precision := (p_shopper ->> 'lng')::double precision;
begin
  if p_shopper is null or v_lat is null or v_lng is null then return; end if;
  if v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    raise exception 'Invalid shopper location' using errcode = '22023';
  end if;
  update public.orders
     set shopper_lat = v_lat, shopper_lng = v_lng,
         shopper_accuracy_m = least(greatest(coalesce((p_shopper ->> 'accuracy')::numeric, 0), 0), 100000),
         shopper_located_at = now()
   where id = p_order and shopper_lat is null;
end;
$$;

create or replace function public.complete_checkout_payment(p_transaction_ref text, p_provider text, p_gateway_transaction_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.checkout_payments%rowtype;
  v_order_id uuid;
  v_order_subtotal integer;
begin
  if p_provider not in ('pesapal', 'stripe', 'snippe', 'paypal') then
    raise exception 'Unsupported payment provider';
  end if;

  select * into v_payment
    from public.checkout_payments
    where transaction_ref = p_transaction_ref
    for update;
  if not found then raise exception 'Payment reference not found'; end if;
  if v_payment.provider is distinct from p_provider then
    raise exception 'Payment provider does not match';
  end if;
  if v_payment.gateway_transaction_id is distinct from p_gateway_transaction_id then
    raise exception 'Payment transaction ID does not match';
  end if;

  if v_payment.order_id is not null then
    return v_payment.order_id;
  end if;
  if v_payment.status <> 'pending' then raise exception 'Payment is not pending'; end if;

  v_order_id := public.place_paid_order(
    v_payment.customer_id,
    v_payment.mode,
    v_payment.items,
    v_payment.delivery_fee,
    v_payment.distance_km,
    v_payment.dest_lat,
    v_payment.dest_lng
  );
  select subtotal into v_order_subtotal from public.orders where id = v_order_id;
  if v_order_subtotal + v_payment.delivery_fee - coalesce(v_payment.discount, 0) <> v_payment.amount then
    raise exception 'Paid amount does not match the order total';
  end if;

  update public.orders
    set delivery_window = v_payment.delivery_window,
        payment_method = v_payment.provider,
        contact_name = v_payment.customer_name,
        contact_email = v_payment.customer_email,
        contact_phone = v_payment.customer_phone,
        recipient_name = v_payment.recipient_name,
        recipient_phone = v_payment.recipient_phone,
        delivery_address = v_payment.delivery_address
    where id = v_order_id;
  if v_payment.shopper_lat is not null then
    perform public.save_shopper_pin(v_order_id, jsonb_build_object(
      'lat', v_payment.shopper_lat, 'lng', v_payment.shopper_lng, 'accuracy', v_payment.shopper_accuracy_m));
  end if;
  if v_payment.promo_code is not null and coalesce(v_payment.discount, 0) > 0 then
    perform public.redeem_promo(v_order_id, v_payment.promo_code,
      case when v_payment.assisted_by is not null then 'assisted' when v_payment.client_platform = 'web' then 'web' else 'app' end,
      v_payment.discount);
  end if;
  update public.checkout_payments
    set status = 'paid', order_id = v_order_id, paid_at = now()
    where transaction_ref = p_transaction_ref;
  return v_order_id;
end;
$$;

revoke all on function public.promo_evaluate(text, uuid, text, integer, integer, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.redeem_promo(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.save_shopper_pin(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.place_cash_order_v2(uuid, text, text, jsonb, integer, numeric, double precision, double precision, text, text, text, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.place_paid_order(uuid, text, jsonb, integer, numeric, double precision, double precision) from public, anon, authenticated;
revoke all on function public.place_cash_on_delivery_order(uuid, text, text, jsonb, integer, numeric, double precision, double precision, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.complete_checkout_payment(text, text, text) from public, anon, authenticated;
grant execute on function public.promo_evaluate(text, uuid, text, integer, integer, text, uuid, boolean) to service_role;
grant execute on function public.redeem_promo(uuid, text, text, integer) to service_role;
grant execute on function public.save_shopper_pin(uuid, jsonb) to service_role;
grant execute on function public.place_cash_order_v2(uuid, text, text, jsonb, integer, numeric, double precision, double precision, text, text, text, text, text, text, text, text, text, jsonb) to service_role;
grant execute on function public.place_paid_order(uuid, text, jsonb, integer, numeric, double precision, double precision) to service_role;
grant execute on function public.place_cash_on_delivery_order(uuid, text, text, jsonb, integer, numeric, double precision, double precision, text, text, text, text, text, text, text) to service_role;
grant execute on function public.complete_checkout_payment(text, text, text) to service_role;

-- 5. eOffice mirror: promo discount, and the delivery fee counted once --------------------

alter table public.eoffice_quotes add column if not exists discount integer not null default 0;
do $$ begin
  alter table public.eoffice_quotes add constraint eoffice_quotes_discount_check check (discount >= 0);
exception when duplicate_object then null; end $$;

-- A promo redemption changes the order row; make sure the mirror sees discount changes.
create or replace function public.eoffice_sync_order(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype; v_quote uuid; v_hub uuid; v_local timestamp; v_window text; v_date date;
  v_phone text; v_name text; v_area text; v_notes text; v_before text; v_after text; v_code text; v_created boolean := false;
  v_fee integer;
begin
  select * into o from public.orders where id = p_order;
  if not found then return null; end if;
  v_phone := left(regexp_replace(coalesce(nullif(o.contact_phone, ''), o.recipient_phone, ''), '[^0-9+]', '', 'g'), 20);
  if char_length(v_phone) < 7 then return null; end if;
  v_name := left(coalesce(nullif(btrim(o.contact_name), ''), nullif(btrim(o.recipient_name), ''), 'Saplaya customer'), 120);
  if char_length(v_name) < 2 then v_name := 'Saplaya customer'; end if;
  v_area := left(btrim(split_part(coalesce(o.delivery_address, ''), ',', 1)), 120);
  if char_length(v_area) < 2 then v_area := 'Delivery address on the order'; end if;
  v_local := coalesce(o.requested_delivery_at, o.created_at) at time zone 'Africa/Dar_es_Salaam';
  v_window := case when o.delivery_window in ('morning', 'evening') then o.delivery_window
    when extract(hour from v_local) < 12 then 'morning' else 'evening' end;
  v_date := v_local::date;
  -- orders.delivery_fee already includes the delivery speed fee.
  v_fee := greatest(coalesce(o.delivery_fee, 0), 0);
  v_notes := concat_ws(E'\n',
    'Platform order ' || upper(left(o.id::text, 8)) || ' (' || o.mode || ', ' || replace(o.delivery_window, '_', ' ') || ' delivery, ' || replace(o.payment_method, '_', ' ') || ').',
    case when nullif(btrim(o.recipient_name), '') is not null and o.recipient_name is distinct from o.contact_name
      then 'Deliver to ' || o.recipient_name || coalesce(' (' || o.recipient_phone || ')', '') || '.' end,
    case when coalesce(o.discount, 0) > 0 then 'Promo ' || coalesce(o.promo_code, '') || ': ' || o.discount || ' TZS off.' end,
    nullif(btrim(o.special_instructions), ''));
  select id, status into v_quote, v_before from public.eoffice_quotes where order_id = o.id;
  if v_quote is null then
    v_hub := public.eoffice_mall_for(o.dest_lat, o.dest_lng);
    if v_hub is null then return null; end if;
    insert into public.eoffice_quotes (hub_id, status, customer_name, customer_phone, customer_email, delivery_area, delivery_address,
      delivery_window, delivery_date, delivery_fee, subtotal, discount, source, notes, created_by, created_by_name, order_id, created_at
    ) values (v_hub, public.eoffice_status_for_order(o.status), v_name, v_phone, nullif(o.contact_email, ''), v_area, o.delivery_address,
      v_window, v_date, v_fee, greatest(coalesce(o.subtotal, 0), 0), greatest(coalesce(o.discount, 0), 0), 'platform', v_notes,
      coalesce(o.assisted_by, o.ordered_by, o.customer_id, '00000000-0000-0000-0000-000000000000'::uuid),
      case when o.assisted_by is not null then 'Saplaya team (admin panel)' else 'Saplaya website or app' end, o.id, o.created_at)
    on conflict (order_id) where order_id is not null do nothing returning id into v_quote;
    if v_quote is null then select id, status into v_quote, v_before from public.eoffice_quotes where order_id = o.id;
    else v_created := true; end if;
  end if;
  if not v_created then
    v_after := public.eoffice_next_status(v_before, o.status);
    update public.eoffice_quotes set status = v_after, customer_name = v_name, customer_phone = v_phone, customer_email = nullif(o.contact_email, ''),
      delivery_area = v_area, delivery_address = o.delivery_address, delivery_window = v_window, delivery_date = v_date,
      delivery_fee = v_fee, subtotal = greatest(coalesce(o.subtotal, 0), 0), discount = greatest(coalesce(o.discount, 0), 0), notes = v_notes, updated_at = now()
    where id = v_quote and (status, customer_name, customer_phone, customer_email, delivery_area, delivery_address, delivery_window, delivery_date, delivery_fee, subtotal, discount, notes)
      is distinct from (v_after, v_name, v_phone, nullif(o.contact_email, ''), v_area, o.delivery_address, v_window, v_date,
        v_fee, greatest(coalesce(o.subtotal, 0), 0), greatest(coalesce(o.discount, 0), 0), v_notes);
  end if;
  insert into public.eoffice_quote_lines (quote_id, position, catalog_product_id, name, unit, category, qty, unit_price, line_total, micro, off_catalog, order_item_id)
  select v_quote, row_number() over (order by i.id) - 1 + coalesce((select count(*) from public.eoffice_quote_lines l where l.quote_id = v_quote), 0),
    p.catalog_product_id, left(coalesce(nullif(btrim(p.name), ''), 'Product'), 120) || case when nullif(btrim(i.package), '') is not null then left(' (' || i.package || ')', 60) else '' end,
    left(coalesce(nullif(btrim(i.unit), ''), nullif(btrim(p.unit), ''), 'unit'), 20), coalesce(nullif(btrim(p.category), ''), 'Other'),
    i.qty, greatest(i.unit_price, 0), greatest(round(i.qty * i.unit_price)::integer, 0), false, p.catalog_product_id is null, i.id
  from public.order_items i join public.products p on p.id = i.product_id
  where i.order_id = o.id and i.qty > 0 and not exists (select 1 from public.eoffice_quote_lines l where l.order_item_id = i.id);
  update public.eoffice_quote_lines l set qty = i.qty, unit_price = greatest(i.unit_price, 0), line_total = greatest(round(i.qty * i.unit_price)::integer, 0)
  from public.order_items i where l.order_item_id = i.id and i.order_id = o.id and i.qty > 0 and (l.qty, l.unit_price) is distinct from (i.qty, greatest(i.unit_price, 0));
  if v_created or (v_after is not null and v_after is distinct from v_before) then
    begin
      select code, hub_id into v_code, v_hub from public.eoffice_quotes where id = v_quote;
      insert into public.audit_trails (actor_id, actor_name, action, entity, entity_id, hub_id, detail)
      values (null, case when o.assisted_by is not null then 'Saplaya team (admin panel)' else 'Saplaya website or app' end,
        case when v_created then 'online.placed' else 'online.status' end, 'quote', v_quote::text, v_hub,
        jsonb_build_object('code', v_code, 'order', upper(left(o.id::text, 8)), 'channel', 'online', 'from', v_before,
          'to', coalesce(v_after, public.eoffice_status_for_order(o.status)),
          'total', greatest(coalesce(o.subtotal, 0), 0) + v_fee - greatest(coalesce(o.discount, 0), 0), 'payment', o.payment_method));
    exception when others then raise warning 'eOffice audit skipped for order %: %', o.id, sqlerrm;
    end;
  end if;
  return v_quote;
end;
$$;
