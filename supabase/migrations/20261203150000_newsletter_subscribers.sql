-- Stage 10: footer newsletter sign-ups. Written only by the API (service role).

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 5 and 200 and email = lower(email)),
  status text not null default 'subscribed' check (status in ('subscribed', 'unsubscribed')),
  source text not null default 'www' check (source in ('www', 'app')),
  locale text check (locale is null or char_length(locale) <= 12),
  consent_at timestamptz not null default now(),
  unsubscribed_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists newsletter_subscribers_email_idx on public.newsletter_subscribers (email);

alter table public.newsletter_subscribers enable row level security;
revoke all on public.newsletter_subscribers from anon, authenticated;
grant all on public.newsletter_subscribers to service_role;
