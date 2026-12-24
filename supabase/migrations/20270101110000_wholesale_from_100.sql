-- Wholesale starts at 100 of the product's unit (100 kg, 100 pieces, 100 bunches...) for every product.
-- Bulk and mega-bulk keep their rule of 10x and 100x the wholesale minimum (1,000 and 10,000).
-- Prices are unchanged. Catalog updates also reach linked farm listings through the existing sync trigger.

update public.catalog_products set wholesale_min_qty = 100, updated_at = now() where wholesale_min_qty is distinct from 100;
update public.products set wholesale_min_qty = 100 where wholesale_min_qty is distinct from 100;

alter table public.catalog_products alter column wholesale_min_qty set default 100;
alter table public.products alter column wholesale_min_qty set default 100;

update public.platform_settings set wholesale_min_default = 100 where wholesale_min_default is distinct from 100;
