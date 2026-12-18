-- How a product photo sits on the shop card, chosen per photo address.
-- auto: photos with their own background fill the card; photos on white stay whole on white.
-- fill: always fill the card edge to edge. white: always the whole product on white.
create table if not exists public.photo_display (
  image_url text primary key,
  fit text not null default 'auto' check (fit in ('auto', 'fill', 'white')),
  updated_at timestamptz not null default now()
);

alter table public.photo_display enable row level security;
revoke all on public.photo_display from anon, authenticated;

-- Where the picture sits inside white padding, and how white its own edge is:
-- {"x","y","w","h"} as shares of the photo (0 to 1), "white" 0 to 100.
alter table public.photo_checks add column if not exists content jsonb;
