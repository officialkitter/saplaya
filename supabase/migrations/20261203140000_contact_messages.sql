-- Stage 9: messages from the public Contact form. Written only by the API (service role).

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  email text check (email is null or char_length(email) <= 200),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  topic text not null check (topic in ('order', 'delivery', 'wholesale', 'farmer', 'account', 'other')),
  order_ref text check (order_ref is null or char_length(order_ref) <= 40),
  message text not null check (char_length(message) between 10 and 3000),
  source text not null default 'www' check (source in ('www', 'app')),
  customer_id uuid references auth.users(id) on delete set null,
  ip_hash text,
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  status text not null default 'new' check (status in ('new', 'in_progress', 'closed')),
  created_at timestamptz not null default now(),
  constraint contact_messages_reachable check (email is not null or phone is not null)
);

create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_status_idx on public.contact_messages (status, created_at desc);

alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from anon, authenticated;
grant all on public.contact_messages to service_role;
