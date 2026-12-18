-- Photos that show the wrong product are hidden from the shop (the product shows a plain name
-- tile, or a correct photo of a sibling option) until a right photo is approved.
alter table public.photo_display add column if not exists hidden boolean not null default false;
alter table public.photo_display add column if not exists hidden_reason text;

-- Replacement photos waiting for an administrator. Nothing changes on a product until approved.
create table if not exists public.photo_proposals (
  id uuid primary key default gen_random_uuid(),
  catalog_product_id uuid not null references public.catalog_products(id) on delete cascade,
  image_url text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  proposed_by text not null default 'staff',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
create index if not exists photo_proposals_pending_idx on public.photo_proposals (catalog_product_id) where status = 'pending';

alter table public.photo_proposals enable row level security;
revoke all on public.photo_proposals from anon, authenticated;
