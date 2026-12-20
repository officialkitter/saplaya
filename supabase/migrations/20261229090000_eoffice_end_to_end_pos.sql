-- e-Office end to end: platform orders move through the market, dispatch and ledger like any quotation;
-- the point of sale records walk-in sales; on-ground cash and stock moves are kept; online events reach the audit trail.
-- Additive only.

-- 1. Point-of-sale sales are quotations with source 'pos', a payment method and an idempotency key for offline phones.
alter table public.eoffice_quotes drop constraint if exists eoffice_quotes_source_check;
alter table public.eoffice_quotes add constraint eoffice_quotes_source_check
  check (source = any (array['text', 'image', 'manual', 'platform', 'pos']));

alter table public.eoffice_quotes add column if not exists payment_method text;
alter table public.eoffice_quotes drop constraint if exists eoffice_quotes_payment_method_check;
alter table public.eoffice_quotes add constraint eoffice_quotes_payment_method_check
  check (payment_method is null or payment_method = any (array['cash', 'mobile_money', 'card', 'bank', 'credit']));

alter table public.eoffice_quotes add column if not exists offline_id text;
create unique index if not exists eoffice_quotes_offline_id_key on public.eoffice_quotes (offline_id) where offline_id is not null;

-- Walk-in customers may leave no phone number.
alter table public.eoffice_quotes drop constraint if exists eoffice_quotes_customer_phone_check;
alter table public.eoffice_quotes add constraint eoffice_quotes_customer_phone_check
  check ((source = 'pos' and customer_phone = '') or (char_length(customer_phone) >= 7 and char_length(customer_phone) <= 20));

-- 2. On-ground activity at a mall or store: cash in and out, expenses, stock received, wastage, notes.
create table if not exists public.eoffice_activities (
  id uuid primary key default gen_random_uuid(),
  hub_id uuid not null references public.regional_hubs(id),
  kind text not null check (kind = any (array['cash_in', 'cash_out', 'expense', 'stock_in', 'wastage', 'note'])),
  amount integer check (amount is null or (amount >= 0 and amount <= 100000000)),
  note text not null check (char_length(note) between 2 and 400),
  payment_method text check (payment_method is null or payment_method = any (array['cash', 'mobile_money', 'card', 'bank', 'credit'])),
  created_by uuid not null,
  created_by_name text not null,
  offline_id text unique,
  created_at timestamptz not null default now()
);
create index if not exists eoffice_activities_hub_at on public.eoffice_activities (hub_id, created_at desc);
alter table public.eoffice_activities enable row level security;
-- Only the backend (service role) reads and writes; no client policies.

-- 3. Status rank for forward-only syncing.
create or replace function public.eoffice_status_rank(p_status text)
returns integer language sql immutable set search_path to '' as $$
  select case p_status
    when 'quoted' then 0 when 'accepted' then 1 when 'procuring' then 2 when 'procured' then 3
    when 'packed' then 4 when 'dispatched' then 5 when 'delivered' then 6 else -1 end
$$;

-- An order's status only moves its quotation forward, so the e-Office can take a platform order
-- to the market (procuring, procured) without the order pulling it back to "accepted".
-- A cancelled order always cancels; an order brought back from cancelled reopens the quotation.
create or replace function public.eoffice_next_status(p_current text, p_order_status text)
returns text language sql immutable set search_path to '' as $$
  select case
    when public.eoffice_status_for_order(p_order_status) = 'cancelled' then 'cancelled'
    when p_current is null or p_current = 'cancelled' then public.eoffice_status_for_order(p_order_status)
    when public.eoffice_status_rank(public.eoffice_status_for_order(p_order_status)) > public.eoffice_status_rank(p_current)
      then public.eoffice_status_for_order(p_order_status)
    else p_current end
$$;

create or replace function public.eoffice_sync_order(p_order uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  v_before text;
  v_after text;
  v_code text;
  v_created boolean := false;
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

  select id, status into v_quote, v_before from public.eoffice_quotes where order_id = o.id;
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
    if v_quote is null then
      select id, status into v_quote, v_before from public.eoffice_quotes where order_id = o.id;
    else
      v_created := true;
    end if;
  end if;

  if not v_created then
    v_after := public.eoffice_next_status(v_before, o.status);
    update public.eoffice_quotes set
      status = v_after,
      customer_name = v_name, customer_phone = v_phone, customer_email = nullif(o.contact_email, ''),
      delivery_area = v_area, delivery_address = o.delivery_address,
      delivery_window = v_window, delivery_date = v_date,
      delivery_fee = coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0),
      subtotal = greatest(coalesce(o.subtotal, 0), 0), notes = v_notes, updated_at = now()
    where id = v_quote
      and (status, customer_name, customer_phone, customer_email, delivery_area, delivery_address, delivery_window, delivery_date, delivery_fee, subtotal, notes)
        is distinct from
          (v_after, v_name, v_phone, nullif(o.contact_email, ''), v_area, o.delivery_address, v_window, v_date,
           coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0), greatest(coalesce(o.subtotal, 0), 0), v_notes);
  end if;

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

  -- Online events in the audit trail: a new order, and status moves made outside the e-Office
  -- (the e-Office writes its own entries before it moves the order, so those are not repeated).
  if v_created or (v_after is not null and v_after is distinct from v_before) then
    begin
      select code, hub_id into v_code, v_hub from public.eoffice_quotes where id = v_quote;
      insert into public.audit_trails (actor_id, actor_name, action, entity, entity_id, hub_id, detail)
      values (
        null,
        case when o.assisted_by is not null then 'Saplaya team (admin panel)' else 'Saplaya website or app' end,
        case when v_created then 'online.placed' else 'online.status' end,
        'quote', v_quote::text, v_hub,
        jsonb_build_object('code', v_code, 'order', upper(left(o.id::text, 8)), 'channel', 'online',
          'from', v_before, 'to', coalesce(v_after, public.eoffice_status_for_order(o.status)),
          'total', greatest(coalesce(o.subtotal, 0), 0) + coalesce(o.delivery_fee, 0) + coalesce(o.delivery_speed_fee, 0),
          'payment', o.payment_method)
      );
    exception when others then
      raise warning 'e-Office audit skipped for order %: %', o.id, sqlerrm;
    end;
  end if;

  return v_quote;
end;
$function$;

revoke execute on function public.eoffice_status_rank(text) from public, anon, authenticated;
revoke execute on function public.eoffice_next_status(text, text) from public, anon, authenticated;
