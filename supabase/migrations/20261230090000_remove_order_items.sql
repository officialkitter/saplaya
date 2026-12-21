-- Remove single items from an order (admin panel and e-Office), keeping a full record of what was removed.
-- Additive: a new record table and a new function. Rows removed from order_items are copied first.

create table if not exists public.order_item_removals (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  order_item_id uuid not null,
  item jsonb not null,
  removed_by uuid,
  removed_by_name text not null,
  reason text,
  channel text not null check (channel = any (array['admin', 'eoffice'])),
  removed_at timestamptz not null default now()
);
create index if not exists order_item_removals_order on public.order_item_removals (order_id);
alter table public.order_item_removals enable row level security;

-- Removes items from a cash-on-delivery order that has not left yet. Returns stock, cancels a farm order
-- left with nothing, recomputes the subtotal (the e-Office quotation follows through its trigger).
create or replace function public.remove_order_items(
  p_order uuid, p_items uuid[], p_actor uuid, p_actor_name text, p_reason text, p_channel text
) returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare
  o public.orders%rowtype;
  r record;
  v_left integer;
  v_subtotal integer;
  v_removed jsonb := '[]'::jsonb;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if o.status not in ('pending', 'packing') then raise exception 'ORDER_LOCKED'; end if;
  if o.payment_method <> 'cash_on_delivery' then raise exception 'ORDER_PAID_ONLINE'; end if;
  if coalesce(array_length(p_items, 1), 0) = 0 then raise exception 'NOTHING_TO_REMOVE'; end if;
  if exists (select 1 from unnest(p_items) as wanted(id) where not exists (select 1 from public.order_items i where i.id = wanted.id and i.order_id = p_order)) then
    raise exception 'ITEM_NOT_IN_ORDER';
  end if;
  select count(*) into v_left from public.order_items where order_id = p_order and not (id = any (p_items));
  if v_left = 0 then raise exception 'WOULD_EMPTY_ORDER'; end if;

  for r in
    select i.*, p.name as product_name from public.order_items i left join public.products p on p.id = i.product_id
    where i.order_id = p_order and i.id = any (p_items)
  loop
    insert into public.order_item_removals (order_id, order_item_id, item, removed_by, removed_by_name, reason, channel)
    values (p_order, r.id, jsonb_build_object('product_id', r.product_id, 'name', r.product_name, 'qty', r.qty, 'unit', r.unit,
      'unit_price', r.unit_price, 'package', r.package, 'supplier_id', r.supplier_id, 'supplier_order_id', r.supplier_order_id,
      'line_total', round(r.qty * r.unit_price)), p_actor, coalesce(nullif(btrim(p_actor_name), ''), 'Team member'), nullif(btrim(p_reason), ''), p_channel);
    update public.products set stock = stock + r.qty where id = r.product_id;
    insert into public.inventory_movements (supplier_id, product_id, order_id, kind, qty_change, stock_after)
    select r.supplier_id, r.product_id, p_order, 'cancel_return', r.qty, stock from public.products where id = r.product_id;
    delete from public.eoffice_quote_lines where order_item_id = r.id;
    delete from public.order_items where id = r.id;
    v_removed := v_removed || jsonb_build_object('name', r.product_name, 'qty', r.qty, 'unit', r.unit, 'line_total', round(r.qty * r.unit_price));
  end loop;

  -- A farm order left with no items is cancelled (its stock is already back).
  update public.supplier_orders s set status = 'cancelled', updated_at = now(), status_updated_by = p_actor
  where s.order_id = p_order and s.status <> 'cancelled'
    and not exists (select 1 from public.order_items i where i.supplier_order_id = s.id);

  select coalesce(sum(round(qty * unit_price)), 0)::integer into v_subtotal from public.order_items where order_id = p_order;
  update public.orders set subtotal = v_subtotal where id = p_order;
  update public.eoffice_quotes q set subtotal = coalesce((select sum(l.line_total) from public.eoffice_quote_lines l where l.quote_id = q.id), 0), updated_at = now()
  where q.order_id = p_order;

  return jsonb_build_object('subtotal', v_subtotal, 'removed', v_removed, 'items_left', v_left);
end;
$$;

revoke execute on function public.remove_order_items(uuid, uuid[], uuid, text, text, text) from public, anon, authenticated;
