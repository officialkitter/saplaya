-- Product photos: clean white-background copies, the original kept for undo, and credits
-- for photos taken from open libraries (Wikimedia Commons, Openverse). Additive only.

alter table public.catalog_products
  add column if not exists image_original_url text;

comment on column public.catalog_products.image_original_url is
  'The photo before it was replaced by a cleaned copy or an open-library photo; used to undo.';

-- Who made a photo and under which licence; shown under the photo where a licence asks for it.
create table if not exists public.photo_credits (
  image_url text primary key,
  source text not null check (source in ('Wikimedia Commons', 'Openverse')),
  title text,
  author text,
  license text not null,
  license_url text,
  page_url text not null,
  added_by uuid,
  created_at timestamptz not null default now()
);

alter table public.photo_credits enable row level security;
revoke all on public.photo_credits from anon, authenticated;

-- Size and background of each photo, measured once by the server.
create table if not exists public.photo_checks (
  image_url text primary key,
  width integer not null,
  height integer not null,
  white_border integer not null check (white_border between 0 and 100),
  uniform_border integer not null check (uniform_border between 0 and 100),
  checked_at timestamptz not null default now()
);

alter table public.photo_checks enable row level security;
revoke all on public.photo_checks from anon, authenticated;

-- Cleaned photos are WebP.
update storage.buckets
  set allowed_mime_types = array(select distinct unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['image/webp']))
  where id = 'catalog-product-images' and not ('image/webp' = any(coalesce(allowed_mime_types, '{}'::text[])));
