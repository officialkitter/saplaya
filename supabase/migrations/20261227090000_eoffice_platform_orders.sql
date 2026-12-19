-- Platform orders appear in the e-Office as linked quotations.
--
-- Every order placed on the website or the app (by a customer, a guest or a staff member in the
-- admin panel) gets one e-Office quotation in the mall nearest to the delivery point, with one line
-- per order item. The admin panel stays in charge of the order: when it changes (details, items,
-- status), the quotation follows. The e-Office never writes back to the order.
--
-- Linking must never stop an order from being placed, so every trigger swallows its own errors and
-- leaves a warning in the database log instead.

alter table public.eoffice_quotes
  add column if not exists order_id uuid references public.orders(id) on delete set null;
create unique index if not exists eoffice_quotes_order_id_key on public.eoffice_quotes (order_id) where order_id is not null;

alter table public.eoffice_quotes drop constraint if exists eoffice_quotes_source_check;
alter table public.eoffice_quotes add constraint eoffice_quotes_source_check
  check (source in ('text', 'image', 'manual', 'platform'));

alter table public.eoffice_quote_lines
  add column if not exists order_item_id uuid references public.order_items(id) on delete set null;
create unique index if not exists eoffice_quote_lines_order_item_key on public.eoffice_quote_lines (order_item_id) where order_item_id is not null;

-- Platform lines carry the storefront price, which can be below the e-Office minimum for a
-- hand-taken order. Hand-taken lines are still held to that minimum by the e-Office gateway.
alter table public.eoffice_quote_lines drop constraint if exists eoffice_quote_lines_line_total_check;
alter table public.eoffice_quote_lines add constraint eoffice_quote_lines_line_total_check check (line_total >= 0);

-- Nearest open mall to a point; the oldest open mall when the point is unknown.
create or replace function public.eoffice_mall_for(p_lat double precision, p_lng double precision)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select h.id
  from public.regional_hubs h
  where h.active
  order by
    case when p_lat is null or p_lng is null or h.latitude is null or h.longitude is null then 1 else 0 end,
    case when p_lat is null or p_lng is null or h.latitude is null or h.longitude is null then 0
         else power(h.latitude::double precision - p_lat, 2)
            + power((h.longitude::double precision - p_lng) * cos(radians(p_lat)), 2) end,
    h.created_at
  limit 1
$$;

create or replace function public.eoffice_status_for_order(p_status text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'pending' then 'accepted'
    when 'packing' then 'packed'
    when 'en_route' then 'dispatched'
    when 'delivered' then 'delivered'
    when 'cancelled' then 'cancelled'
    else 'accepted' end
$$;

-- Create or refresh the quotation for one order, and add or refresh its lines.
create or replace function public.eoffice_sync_order(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype;
  v_quote uuid;
  v_hub uuid;
  v_local timestamp;
  v_window text;
  v_date date;
  v_phone text;
  v_name text;
  v_area text;
  v_notes text;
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
  v_window := case
    when o.delivery_window in ('morning', 'evening') then o.delivery_window
    when extract(hour from v_local) < 12 then 'morning'
    else 'evening' end;
  v_date := v_local::date;

  v_notes := concat_ws(E'\n',
    'Platform order ' || upper(left(o.id::text, 8)) || ' (' || o.mode || ', ' || replace(o.delivery_window, '_', ' ') || ' delivery, ' || replace(o.payment_method, '_', ' ') || ').',
    case when nullif(btrim(o.recipient_name), '') is not null and o.recipient_name is distinct from o.contact_name
      then 'Deliver to ' || o.recipient_name || coalesce(' (' || o.recipient_phone || ')', '') || '.' end,
    nullif(btrim(o.special_instructions), ''));

  select id into v_quote from public.eoffice_quotes where order_id = o.id;
  if v_quote is null then
    v_hub := public.eoffice_mall_for(o.dest_lat, o.dest_lng);
    if v_hub is null then return null; end if;
    insert into public.eoffice_quotes (
      hub_id, status, customer_name, customer_phone, customer_email, delivery_area, delivery_address,
      delivery_window, delivery_date, delivery_fee, subtotal, source, notes, created_by, created_by_name,
      order_id, created_at
    ) values (
      v_hub, public.eoffice_status_for_order(o.status), v_name, v_phone, nullif(o.contact_email, ''), v_area, o.delivery_address,
      v_window, v_date, coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0), greatest(coalesce(o.subtotal, 0), 0), 'platform', v_notes,
      coalesce(o.assisted_by, o.ordered_by, o.customer_id, '00000000-0000-0000-0000-000000000000'::uuid),
      case when o.assisted_by is not null then 'Saplaya team (admin panel)' else 'Saplaya website or app' end,
      o.id, o.created_at
    )
    on conflict (order_id) where order_id is not null do nothing
    returning id into v_quote;
    if v_quote is null then select id into v_quote from public.eoffice_quotes where order_id = o.id; end if;
  else
    update public.eoffice_quotes set
      status = public.eoffice_status_for_order(o.status),
      customer_name = v_name, customer_phone = v_phone, customer_email = nullif(o.contact_email, ''),
      delivery_area = v_area, delivery_address = o.delivery_address,
      delivery_window = v_window, delivery_date = v_date,
      delivery_fee = coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0),
      subtotal = greatest(coalesce(o.subtotal, 0), 0), notes = v_notes, updated_at = now()
    where id = v_quote
      and (status, customer_name, customer_phone, customer_email, delivery_area, delivery_address, delivery_window, delivery_date, delivery_fee, subtotal, notes)
        is distinct from
          (public.eoffice_status_for_order(o.status), v_name, v_phone, nullif(o.contact_email, ''), v_area, o.delivery_address, v_window, v_date,
           coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0), greatest(coalesce(o.subtotal, 0), 0), v_notes);
  end if;

  -- Lines: one per order item, matched by order_item_id.
  insert into public.eoffice_quote_lines (quote_id, position, catalog_product_id, name, unit, category, qty, unit_price, line_total, micro, off_catalog, order_item_id)
  select v_quote,
         row_number() over (order by i.id) - 1 + coalesce((select count(*) from public.eoffice_quote_lines l where l.quote_id = v_quote), 0),
         p.catalog_product_id,
         left(coalesce(nullif(btrim(p.name), ''), 'Product'), 120)
           || case when nullif(btrim(i.package), '') is not null then left(' (' || i.package || ')', 60) else '' end,
         left(coalesce(nullif(btrim(i.unit), ''), nullif(btrim(p.unit), ''), 'unit'), 20),
         coalesce(nullif(btrim(p.category), ''), 'Other'),
         i.qty, greatest(i.unit_price, 0), greatest(round(i.qty * i.unit_price)::integer, 0),
         false, p.catalog_product_id is null, i.id
  from public.order_items i
  join public.products p on p.id = i.product_id
  where i.order_id = o.id and i.qty > 0
    and not exists (select 1 from public.eoffice_quote_lines l where l.order_item_id = i.id);

  update public.eoffice_quote_lines l set
    qty = i.qty, unit_price = greatest(i.unit_price, 0), line_total = greatest(round(i.qty * i.unit_price)::integer, 0)
  from public.order_items i
  where l.order_item_id = i.id and i.order_id = o.id and i.qty > 0
    and (l.qty, l.unit_price) is distinct from (i.qty, greatest(i.unit_price, 0));

  return v_quote;
end;
$$;

create or replace function public.eoffice_on_order_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.eoffice_sync_order(case when tg_table_name = 'orders' then new.id else new.order_id end);
  exception when others then
    raise warning 'e-Office could not link order %: %', case when tg_table_name = 'orders' then new.id else new.order_id end, sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists eoffice_link_order on public.orders;
create trigger eoffice_link_order after insert or update on public.orders
  for each row execute function public.eoffice_on_order_change();

drop trigger if exists eoffice_link_order_item on public.order_items;
create trigger eoffice_link_order_item after insert or update on public.order_items
  for each row execute function public.eoffice_on_order_change();

-- These run only from triggers or the service role, never from the public API.
revoke all on function public.eoffice_mall_for(double precision, double precision) from public, anon, authenticated;
revoke all on function public.eoffice_status_for_order(text) from public, anon, authenticated;
revoke all on function public.eoffice_sync_order(uuid) from public, anon, authenticated;
revoke all on function public.eoffice_on_order_change() from public, anon, authenticated;

-- Bring in the orders that are still open today.
select public.eoffice_sync_order(id) from public.orders where status in ('pending', 'packing', 'en_route');
