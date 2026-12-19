-- e-Office: "hubs" become malls placed on the platform's own location model
-- (country / region / district codes, the same ones Admin -> Team uses for operation areas).
-- Additive only: new columns and a settings table; nothing is dropped.

alter table public.regional_hubs
  add column if not exists country_code text not null default 'TZ' check (country_code ~ '^[A-Z]{2}$'),
  add column if not exists region_code text,
  add column if not exists district_code text,
  add column if not exists district_name text,
  add column if not exists address text check (address is null or char_length(address) <= 300),
  add column if not exists phone text check (phone is null or char_length(phone) <= 20),
  add column if not exists latitude numeric(9,6) check (latitude is null or latitude between -90 and 90),
  add column if not exists longitude numeric(9,6) check (longitude is null or longitude between -180 and 180),
  add column if not exists updated_at timestamptz not null default now();

-- The two existing malls, on the platform's region codes (country-state-city ISO codes).
-- Coordinates are the region's reference point, used only to suggest the nearest mall.
update public.regional_hubs set region_code = '03', latitude = -6.163000, longitude = 35.751600, name = 'Dodoma mall'
  where code = 'DOD' and region_code is null;
update public.regional_hubs set region_code = '02', latitude = -6.792354, longitude = 39.208328, name = 'Dar es Salaam mall'
  where code = 'DAR' and region_code is null;

create index if not exists regional_hubs_location_idx on public.regional_hubs (country_code, region_code);

-- Each employee's chosen primary mall, so it follows them to any device.
create table if not exists public.eoffice_member_settings (
  user_id uuid primary key,
  primary_mall_id uuid references public.regional_hubs(id) on delete set null,
  idle_minutes integer not null default 30 check (idle_minutes between 5 and 480),
  updated_at timestamptz not null default now()
);
alter table public.eoffice_member_settings enable row level security;

-- The language the customer wrote in, so replies go back in that language.
alter table public.eoffice_quotes
  add column if not exists customer_language text check (customer_language is null or customer_language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
