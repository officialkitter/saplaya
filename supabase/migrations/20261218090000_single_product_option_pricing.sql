-- One product, priced by option.
--
-- Each product family (cabinet) now has a base unit and a base retail price. Each option
-- (drawer) in that unit carries a percentage over the base; its retail price is the base
-- plus that percentage. Updating retail_price keeps the existing triggers in charge of the
-- wholesale, bulk and mega-bulk prices and of farm listings.
--
-- Admins can also give an option any extra detail ("Cut: Sliced") in custom_options.
-- Package (Classic / Premium) percentages may now go up to 1000%.
-- Additive only: no column, row or price is removed or changed by the conversion.

alter table public.product_families
  add column if not exists base_unit text,
  add column if not exists base_retail_price integer;

do $$ begin
  alter table public.product_families
    add constraint product_families_base_retail_price_check check (base_retail_price is null or base_retail_price >= 2);
exception when duplicate_object then null; end $$;

alter table public.catalog_products
  add column if not exists price_percent numeric(9, 4),
  add column if not exists custom_options jsonb not null default '{}'::jsonb;

do $$ begin
  alter table public.catalog_products
    add constraint catalog_products_price_percent_check check (price_percent is null or (price_percent >= -90 and price_percent <= 1000));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.catalog_products
    add constraint catalog_products_custom_options_check check (jsonb_typeof(custom_options) = 'object');
exception when duplicate_object then null; end $$;

comment on column public.product_families.base_unit is 'Unit the base price is quoted in (kg, piece, bunch, head...).';
comment on column public.product_families.base_retail_price is 'Retail price per base unit before any option percentage.';
comment on column public.catalog_products.price_percent is 'Percentage over the family base price; null means this option keeps a fixed price.';
comment on column public.catalog_products.custom_options is 'Extra option details set by admin, as {"Cut": "Sliced"}.';

-- The option price: base plus percentage, in whole shillings.
create or replace function public.option_price(p_base integer, p_percent numeric)
returns integer
language sql
immutable
set search_path = public
as $$
  select greatest(2, round(p_base::numeric * (100 + p_percent) / 100))::integer;
$$;

-- Convert today's prices. Base unit: the unit most options use. Base price: the plain option
-- (no details set) when there is one, otherwise the cheapest option in the base unit.
with unit_rank as (
  select family_id, unit,
         row_number() over (partition by family_id order by count(*) desc,
           case unit when 'kg' then 0 when 'piece' then 1 when 'bunch' then 2 when 'head' then 3 else 4 end) as rn
  from public.catalog_products
  where family_id is not null
  group by family_id, unit
),
base as (
  select u.family_id, u.unit,
         coalesce(
           (select min(cp.retail_price) from public.catalog_products cp
             where cp.family_id = u.family_id and cp.unit = u.unit
               and cp.color is null and cp.variety is null and cp.tier is null and cp.grade is null
               and cp.origin is null and cp.size_class is null and cp.cultivation is null
               and cp.condition is null and cp.ripeness is null),
           (select min(cp.retail_price) from public.catalog_products cp
             where cp.family_id = u.family_id and cp.unit = u.unit)
         ) as price
  from unit_rank u
  where u.rn = 1
)
update public.product_families f
set base_unit = b.unit, base_retail_price = b.price
from base b
where f.id = b.family_id and f.base_retail_price is null;

update public.catalog_products cp
set price_percent = round((cp.retail_price::numeric / f.base_retail_price - 1) * 100, 4)
from public.product_families f
where cp.family_id = f.id
  and cp.unit = f.base_unit
  and f.base_retail_price is not null
  and cp.price_percent is null
  and (cp.retail_price::numeric / f.base_retail_price - 1) * 100 between -90 and 1000;

-- A price edited directly (Admin > Catalog) moves the option's percentage with it.
create or replace function public.sync_option_percent()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_base integer;
  v_unit text;
begin
  if new.price_percent is null or new.family_id is null then return new; end if;
  select base_retail_price, base_unit into v_base, v_unit from public.product_families where id = new.family_id;
  if v_base is null or v_unit is distinct from new.unit then return new; end if;
  if new.retail_price = public.option_price(v_base, new.price_percent) then return new; end if;
  new.price_percent := round((new.retail_price::numeric / v_base - 1) * 100, 4);
  if new.price_percent < -90 or new.price_percent > 1000 then new.price_percent := null; end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_option_percent on public.catalog_products;
create trigger trg_sync_option_percent
  before update of retail_price on public.catalog_products
  for each row execute function public.sync_option_percent();

-- Set one option's percentage; its retail price (and so every tier and farm listing) follows.
create or replace function public.set_option_price(p_id uuid, p_percent numeric)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_family uuid;
  v_unit text;
  v_base integer;
  v_base_unit text;
  v_price integer;
begin
  select family_id, unit into v_family, v_unit from public.catalog_products where id = p_id;
  if not found then raise exception 'Catalog product not found' using errcode = 'P0002'; end if;
  if p_percent is null then
    update public.catalog_products set price_percent = null where id = p_id;
    return null;
  end if;
  if p_percent < -90 or p_percent > 1000 then
    raise exception 'An option percentage must be between -90 and 1000.' using errcode = '22023';
  end if;
  select base_retail_price, base_unit into v_base, v_base_unit from public.product_families where id = v_family;
  if v_base is null then
    raise exception 'Set the product base price first.' using errcode = '22023';
  end if;
  if v_base_unit is distinct from v_unit then
    raise exception 'This option is sold per %, but the base price is per %.', v_unit, v_base_unit using errcode = '22023';
  end if;
  v_price := public.option_price(v_base, p_percent);
  update public.catalog_products set price_percent = p_percent, retail_price = v_price where id = p_id;
  return v_price;
end;
$$;

-- Set a product's base price (and unit); every option priced by percentage is repriced.
create or replace function public.set_family_base_price(p_family uuid, p_base integer, p_unit text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unit text;
  v_count integer;
begin
  if p_base is null or p_base < 2 then
    raise exception 'The base price must be at least TZS 2.' using errcode = '22023';
  end if;
  update public.product_families
    set base_retail_price = p_base,
        base_unit = coalesce(nullif(trim(p_unit), ''), base_unit),
        updated_at = now()
    where id = p_family
    returning base_unit into v_unit;
  if not found then raise exception 'Product family not found' using errcode = 'P0002'; end if;
  update public.catalog_products
    set retail_price = public.option_price(p_base, price_percent)
    where family_id = p_family
      and unit = v_unit
      and price_percent is not null
      and retail_price <> public.option_price(p_base, price_percent);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.set_option_price(uuid, numeric) from public, anon, authenticated;
revoke all on function public.set_family_base_price(uuid, integer, text) from public, anon, authenticated;

-- Packaging percentages may go up to 1000% for care and logistics.
create or replace function public.package_unit_price(p_base integer, p_package text)
returns integer
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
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
  if v_pct < 0 or v_pct > 1000 then raise exception 'Package percentage is out of range'; end if;
  return round(p_base::numeric * (100 + v_pct) / 100)::integer;
end;
$function$;
