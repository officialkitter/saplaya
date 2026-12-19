-- Holidays and special days the site celebrates. Fixed-date Tanzanian holidays are built into the
-- web app; this table holds days staff announce (Eid, Easter, Maulid, launches). Read only through the API.
create table if not exists public.site_occasions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 80),
  message text not null default '' check (char_length(message) <= 160),
  theme text not null default 'celebration' check (theme in ('christmas', 'new_year', 'national', 'eid', 'celebration')),
  starts_on date not null,
  ends_on date not null,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint site_occasions_dates check (ends_on >= starts_on and ends_on - starts_on <= 31)
);
alter table public.site_occasions enable row level security;
create index if not exists site_occasions_dates_idx on public.site_occasions (ends_on, starts_on) where active;
