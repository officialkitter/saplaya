-- eOffice: job descriptions and employee work notes for the daily report. Additive only.

alter table public.team_member_profiles
  add column if not exists job_description text
  check (job_description is null or char_length(job_description) <= 4000);

-- Notes an employee writes about their day. Written by the backend (service role) only.
create table if not exists public.eoffice_work_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  author_name text not null default 'Team member',
  hub_id uuid references public.regional_hubs(id) on delete set null,
  day date not null,
  kind text not null check (kind in ('done', 'progress', 'issue', 'plan', 'note')),
  area text check (area is null or char_length(area) <= 40),
  body text not null check (char_length(body) between 1 and 2000),
  offline_id text check (offline_id is null or char_length(offline_id) <= 80),
  created_at timestamptz not null default now(),
  unique (user_id, offline_id)
);
create index if not exists eoffice_work_notes_user_day on public.eoffice_work_notes (user_id, day);
create index if not exists eoffice_work_notes_hub_day on public.eoffice_work_notes (hub_id, day);
alter table public.eoffice_work_notes enable row level security;
