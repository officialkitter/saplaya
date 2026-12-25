-- One row per seller with the figures Saplaya uses to monitor vendors and farms:
-- listings, stock, orders, sales and when they were last active. Read-only; service role only.
create or replace function public.seller_activity_summary(p_channel text default null, p_supplier uuid default null)
returns table (
  id uuid,
  name text,
  channel text,
  market_name text,
  stall_number text,
  status text,
  contact_name text,
  contact_phone text,
  contact_email text,
  region_name text,
  district_name text,
  joined_at timestamptz,
  team_members integer,
  listings_total integer,
  listings_live integer,
  listings_low integer,
  stock_value bigint,
  orders_today integer,
  orders_7d integer,
  orders_30d integer,
  sales_today bigint,
  sales_7d bigint,
  sales_30d bigint,
  open_orders integer,
  cancelled_30d integer,
  last_order_at timestamptz,
  last_listing_change timestamptz,
  last_order_update timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with sellers as (
    select s.* from suppliers s
    where s.merged_into_supplier_id is null
      and (p_channel is null or s.channel = p_channel)
      and (p_supplier is null or s.id = p_supplier)
  ),
  day0 as (select (date_trunc('day', now() at time zone 'Africa/Dar_es_Salaam') at time zone 'Africa/Dar_es_Salaam') as start),
  lines as (
    select oi.supplier_id, o.id as order_id, o.created_at, o.status, (oi.qty * oi.unit_price)::bigint as value
    from order_items oi
    join orders o on o.id = oi.order_id
    where oi.supplier_id in (select id from sellers) and o.created_at >= now() - interval '30 days'
  ),
  sales as (
    select l.supplier_id,
      count(distinct l.order_id) filter (where l.created_at >= (select start from day0) and l.status <> 'cancelled')::int as orders_today,
      count(distinct l.order_id) filter (where l.created_at >= now() - interval '7 days' and l.status <> 'cancelled')::int as orders_7d,
      count(distinct l.order_id) filter (where l.status <> 'cancelled')::int as orders_30d,
      coalesce(sum(l.value) filter (where l.created_at >= (select start from day0) and l.status <> 'cancelled'), 0)::bigint as sales_today,
      coalesce(sum(l.value) filter (where l.created_at >= now() - interval '7 days' and l.status <> 'cancelled'), 0)::bigint as sales_7d,
      coalesce(sum(l.value) filter (where l.status <> 'cancelled'), 0)::bigint as sales_30d,
      count(distinct l.order_id) filter (where l.status = 'cancelled')::int as cancelled_30d
    from lines l group by l.supplier_id
  ),
  listings as (
    select p.supplier_id,
      count(*)::int as listings_total,
      count(*) filter (where p.active and p.stock > 0)::int as listings_live,
      count(*) filter (where p.active and p.stock > 0 and p.low_stock_at is not null and p.stock <= p.low_stock_at)::int as listings_low,
      coalesce(sum((p.stock * p.retail_price)::bigint) filter (where p.active and p.stock > 0), 0)::bigint as stock_value,
      max(coalesce(p.updated_at, p.created_at)) as last_listing_change
    from products p where p.supplier_id in (select id from sellers) group by p.supplier_id
  ),
  fulfilment as (
    select so.supplier_id,
      count(*) filter (where so.status in ('pending', 'packing', 'en_route'))::int as open_orders,
      max(so.updated_at) as last_order_update
    from supplier_orders so where so.supplier_id in (select id from sellers) group by so.supplier_id
  ),
  latest as (
    select oi.supplier_id, max(o.created_at) as last_order_at
    from order_items oi join orders o on o.id = oi.order_id
    where oi.supplier_id in (select id from sellers) group by oi.supplier_id
  ),
  people as (
    select tm.supplier_id, count(*)::int as team_members
    from team_members tm where tm.supplier_id in (select id from sellers) and tm.status in ('active', 'invited')
    group by tm.supplier_id
  )
  select s.id, s.name, s.channel, s.market_name, s.stall_number, s.status,
    s.contact_name, s.contact_phone, s.contact_email, s.region_name, s.district_name, s.created_at,
    coalesce(pe.team_members, 0),
    coalesce(li.listings_total, 0), coalesce(li.listings_live, 0), coalesce(li.listings_low, 0), coalesce(li.stock_value, 0),
    coalesce(sa.orders_today, 0), coalesce(sa.orders_7d, 0), coalesce(sa.orders_30d, 0),
    coalesce(sa.sales_today, 0), coalesce(sa.sales_7d, 0), coalesce(sa.sales_30d, 0),
    coalesce(fu.open_orders, 0), coalesce(sa.cancelled_30d, 0),
    la.last_order_at, li.last_listing_change, fu.last_order_update
  from sellers s
  left join sales sa on sa.supplier_id = s.id
  left join listings li on li.supplier_id = s.id
  left join fulfilment fu on fu.supplier_id = s.id
  left join latest la on la.supplier_id = s.id
  left join people pe on pe.supplier_id = s.id
  order by coalesce(sa.sales_30d, 0) desc, s.name;
$$;

revoke all on function public.seller_activity_summary(text, uuid) from public, anon, authenticated;
grant execute on function public.seller_activity_summary(text, uuid) to service_role;
