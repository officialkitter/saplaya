-- "Cabinet and drawer" catalog: a product family (the cabinet, e.g. Apple / Tufaha) groups
-- catalog products (the drawers, e.g. Red Apple Grade A, Premium). Each drawer carries
-- structured attributes, the pack sizes shoppers can pick, and an optional minimum order.
--
-- Additive only. Farm listings (products) keep linking to catalog_products, quantities stay
-- in each drawer's own unit, so pricing, farm matching, payments and order placement are
-- unchanged.

create table if not exists public.product_families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  local_name text check (local_name is null or length(trim(local_name)) between 1 and 80),
  category text check (category is null or length(trim(category)) between 1 and 80),
  description text check (description is null or length(description) <= 600),
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists product_families_name_key on public.product_families (lower(trim(name)));

alter table public.product_families enable row level security;
drop policy if exists product_families_public_read on public.product_families;
create policy product_families_public_read on public.product_families
  for select to anon, authenticated using (active);

alter table public.catalog_products
  add column if not exists family_id uuid references public.product_families(id) on delete set null,
  add column if not exists variety text check (variety is null or length(trim(variety)) between 1 and 40),
  add column if not exists tier text check (tier is null or tier in ('essential', 'classic', 'premium')),
  add column if not exists grade text check (grade is null or grade in ('A', 'B', 'C')),
  add column if not exists origin text check (origin is null or length(trim(origin)) between 2 and 80),
  add column if not exists size_class text check (size_class is null or size_class in ('small', 'medium', 'large')),
  add column if not exists cultivation text check (cultivation is null or cultivation in ('organic', 'conventional')),
  add column if not exists condition text check (condition is null or condition in ('fresh', 'dried')),
  -- Smallest quantity of this drawer per order line, in the drawer's own unit (e.g. 10 pieces, 2 kg).
  add column if not exists min_order_qty numeric check (min_order_qty is null or (min_order_qty > 0 and min_order_qty <= 10000)),
  -- Pack sizes offered to shoppers: [{"label":"Fungu of 5","qty":5,"kind":"bundle"}, ...]; qty is in the drawer's unit.
  add column if not exists pack_options jsonb check (
    pack_options is null or (jsonb_typeof(pack_options) = 'array' and jsonb_array_length(pack_options) <= 8)
  );
create index if not exists catalog_products_family_idx on public.catalog_products (family_id) where family_id is not null;

-- Minimum line value per tier, in TZS, e.g. {"premium": 20000}. Empty means no tier minimum.
alter table public.platform_settings
  add column if not exists tier_min_order_value jsonb not null default '{}'::jsonb;

-- Minimums are checked by the API (quote, payment start, cash on delivery, staff orders)
-- before any money moves. They are not a trigger: paid orders are written after payment,
-- and a trigger could reject an order that is already paid for.

-- Reference implementation: apples. Attributes come only from what the existing names say;
-- origin, size and cultivation are left for staff to fill in.
insert into public.product_families (name, local_name, category, description)
values ('Apple', 'Tufaha', 'Fruit', 'Fresh apples by variety, grade and class.')
on conflict ((lower(trim(name)))) do nothing;

update public.catalog_products c
set family_id = f.id,
    condition = coalesce(c.condition, 'fresh'),
    variety = coalesce(c.variety, case when c.name ilike '%green%' then 'Green' when c.name ilike '%red%' then 'Red' end),
    grade = coalesce(c.grade, upper(substring(c.name from '(?i)grade\s*([abc])\M'))),
    tier = coalesce(c.tier, case when c.name ilike '%premium%' then 'premium' when c.name ilike '%essential%' then 'essential' when c.name ilike '%classic%' then 'classic' end),
    pack_options = coalesce(c.pack_options, case
      when lower(trim(c.unit)) in ('kg', 'kilogram', 'kilo') then
        '[{"label":"1 kg","qty":1,"kind":"weight"},{"label":"2 kg","qty":2,"kind":"weight"},{"label":"5 kg","qty":5,"kind":"weight"}]'::jsonb
      else
        '[{"label":"1 apple","qty":1,"kind":"piece"},{"label":"Fungu of 5","qty":5,"kind":"bundle"},{"label":"Fungu of 10","qty":10,"kind":"bundle"}]'::jsonb
      end)
from public.product_families f
where lower(f.name) = 'apple'
  and (c.name ~* '^\s*(red\s+|green\s+)?apple\M' or c.name ~* 'tufaha')
  and c.name !~* '(cashew|custard|pine|star|rose|sugar|wood|elephant)';


-- Premium apples are sold from 2 kg, the example minimum from the brief.
update public.catalog_products c
set min_order_qty = coalesce(c.min_order_qty, 2)
from public.product_families f
where c.family_id = f.id and lower(f.name) = 'apple' and c.tier = 'premium'
  and lower(trim(c.unit)) in ('kg', 'kilogram', 'kilo');

notify pgrst, 'reload schema';
