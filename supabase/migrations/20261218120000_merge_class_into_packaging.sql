-- Class (Essential / Classic / Premium) becomes the platform's packaging levels.
--
-- Before: some products had a separate "Premium" (or "Classic") option with its own price.
-- After: the Premium level of the product carries that price difference as its own
-- percentage, and the separate option is retired (hidden, never deleted, so past orders and
-- reports keep working). Essential options simply lose the label: Essential is the normal
-- price. A Classic or Premium option with nothing to compare against keeps selling as a plain
-- option. Each product can have its own Classic / Premium percentage; otherwise the platform
-- percentages in Settings apply.

alter table public.product_families
  add column if not exists package_percentages jsonb;

do $$ begin
  alter table public.product_families
    add constraint product_families_package_percentages_check
    check (package_percentages is null or jsonb_typeof(package_percentages) = 'object');
exception when duplicate_object then null; end $$;

comment on column public.product_families.package_percentages is
  'This product''s own Classic / Premium percentages, e.g. {"premium": 33}; missing keys use platform_settings.package_percentages.';

alter table public.catalog_products
  add column if not exists retired_into_package text;

do $$ begin
  alter table public.catalog_products
    add constraint catalog_products_retired_into_package_check
    check (retired_into_package is null or retired_into_package in ('classic', 'premium'));
exception when duplicate_object then null; end $$;

comment on column public.catalog_products.retired_into_package is
  'Set when this option was merged into the product''s Classic or Premium packaging level.';

-- Package price for one listing: its product's own percentage when set, else the platform one.
create or replace function public.package_unit_price(p_base integer, p_package text, p_product uuid)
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
  select (f.package_percentages->>p_package)::numeric into v_pct
    from public.products p
    join public.catalog_products cp on cp.id = p.catalog_product_id
    join public.product_families f on f.id = cp.family_id
    where p.id = p_product;
  if v_pct is null then return public.package_unit_price(p_base, p_package); end if;
  if v_pct < 0 or v_pct > 1000 then raise exception 'Package percentage is out of range'; end if;
  return round(p_base::numeric * (100 + v_pct) / 100)::integer;
end;
$function$;

revoke all on function public.package_unit_price(integer, text, uuid) from public, anon, authenticated;

-- Both order functions price packaging per listing.
do $$
declare
  v_def text;
  v_from text;
  v_to text;
begin
  v_def := pg_get_functiondef('public.place_cash_on_delivery_order(uuid, text, text, jsonb, integer, numeric, double precision, double precision, text, text, text, text, text, text, text)'::regprocedure);
  v_from := 'p_mode),nullif(v_item->>''package'',''''));';
  v_to := 'p_mode),nullif(v_item->>''package'',''''),v_product.id);';
  if position(v_to in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'Cash order pricing line not found exactly once';
    end if;
    execute replace(v_def, v_from, v_to);
  end if;

  v_def := pg_get_functiondef('public.place_paid_order(uuid, text, jsonb, integer, numeric, double precision, double precision)'::regprocedure);
  v_from := '    ), v_package);';
  v_to := '    ), v_package, v_prod.id);';
  if position(v_to in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'Paid order pricing line not found exactly once';
    end if;
    execute replace(v_def, v_from, v_to);
  end if;
end $$;

-- Merge. The comparison option: same unit, still on sale, not itself Classic or Premium, with
-- the same colour, type, origin, size and ripeness (grade may differ; the best grade wins).
-- If there is none, a plain option in the same unit is used.
do $$
declare
  r record;
  v_ref integer;
  v_pct integer;
begin
  for r in
    select * from public.catalog_products
    where tier in ('classic', 'premium') and price_approved and family_id is not null and retired_into_package is null
    order by family_id, tier
  loop
    select max(s.retail_price) into v_ref from public.catalog_products s
      where s.family_id = r.family_id and s.id <> r.id and s.unit = r.unit and s.price_approved
        and (s.tier is null or s.tier = 'essential')
        and s.color is not distinct from r.color and s.variety is not distinct from r.variety
        and s.origin is not distinct from r.origin and s.size_class is not distinct from r.size_class
        and s.ripeness is not distinct from r.ripeness;
    if v_ref is null then
      select max(s.retail_price) into v_ref from public.catalog_products s
        where s.family_id = r.family_id and s.id <> r.id and s.unit = r.unit and s.price_approved
          and (s.tier is null or s.tier = 'essential')
          and s.color is null and s.variety is null and s.origin is null and s.size_class is null and s.ripeness is null;
    end if;
    v_pct := case when v_ref is null then null else round((r.retail_price::numeric / v_ref - 1) * 100)::integer end;

    if v_pct is null or v_pct < 0 or v_pct > 1000 then
      -- Nothing to compare with: keep selling it as a plain option.
      update public.catalog_products set tier = null where id = r.id;
    else
      update public.product_families
        set package_percentages = coalesce(package_percentages, '{}'::jsonb)
              || jsonb_build_object(r.tier, greatest(v_pct, coalesce((package_percentages->>r.tier)::integer, 0))),
            updated_at = now()
        where id = r.family_id;
      update public.catalog_products
        set price_approved = false, retired_into_package = r.tier
        where id = r.id;
    end if;
  end loop;

  -- Essential is the normal price, so the label goes.
  update public.catalog_products set tier = null where tier = 'essential';
end $$;
