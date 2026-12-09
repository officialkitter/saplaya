-- Saplaya shopping assistant: conversations, opt-in preferences and usage metrics.
-- Written only by the API (service role). Conversations are deleted after 30 days; preferences
-- are kept only after the shopper turns memory on and are deleted when they ask.

create table if not exists public.assistant_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  messages jsonb not null default '[]'::jsonb,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assistant_sessions_user_idx on public.assistant_sessions (user_id, updated_at desc);
create index if not exists assistant_sessions_updated_idx on public.assistant_sessions (updated_at);

create table if not exists public.assistant_memory (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 40),
  value text not null check (char_length(value) between 1 and 200),
  consented_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create table if not exists public.assistant_events (
  id bigint generated always as identity primary key,
  session_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  first_text_ms integer,
  total_ms integer,
  tools text[] not null default '{}',
  stop_reason text,
  error text check (error is null or char_length(error) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists assistant_events_created_idx on public.assistant_events (created_at desc);

alter table public.assistant_sessions enable row level security;
alter table public.assistant_memory enable row level security;
alter table public.assistant_events enable row level security;
revoke all on public.assistant_sessions, public.assistant_memory, public.assistant_events from anon, authenticated;
grant all on public.assistant_sessions, public.assistant_memory, public.assistant_events to service_role;
