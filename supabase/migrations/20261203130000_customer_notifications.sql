-- Stage 8: customer notifications (in-app inbox, preferences, web push, product watch).
-- Additive only: new columns, tables, policies and a widened check constraint.

alter table public.notifications
  add column if not exists audience text not null default 'team',
  add column if not exists category text,
  add column if not exists link text,
  add column if not exists dedupe_key text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'notifications_audience_check' and conrelid = 'public.notifications'::regclass
  ) then
    alter table public.notifications
      add constraint notifications_audience_check check (audience in ('team', 'customer'));
  end if;
end $$;

create unique index if not exists notifications_user_dedupe_idx
  on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_customer_inbox_idx
  on public.notifications (user_id, created_at desc) where audience = 'customer';

-- Firebase-signed-in customers resolve to their auth user through current_customer_auth_user_id().
drop policy if exists "Customers can view their notifications" on public.notifications;
create policy "Customers can view their notifications"
  on public.notifications for select
  using (audience = 'customer' and user_id = public.current_customer_auth_user_id());

-- Per-event channel preferences. Missing rows mean the defaults (in-app and push on).
create table if not exists public.notification_preferences (
  customer_id uuid not null references auth.users(id) on delete cascade,
  event text not null check (event in (
    'order_updates', 'planned_orders', 'list_activity', 'wishlist_alerts', 'harvest_today', 'promotions'
  )),
  in_app boolean not null default true,
  push boolean not null default true,
  email boolean not null default false,
  sms boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (customer_id, event)
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon;
grant select on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;
drop policy if exists "Customers can view their notification preferences" on public.notification_preferences;
create policy "Customers can view their notification preferences"
  on public.notification_preferences for select
  using (customer_id = public.current_customer_auth_user_id());

-- Last seen price/stock/harvest per product, so the cron can detect changes for wishlists.
create table if not exists public.product_watch_snapshots (
  product_id uuid primary key references public.products(id) on delete cascade,
  in_stock boolean not null,
  retail_price numeric,
  harvested_at timestamptz,
  captured_at timestamptz not null default now()
);
alter table public.product_watch_snapshots enable row level security;
revoke all on public.product_watch_snapshots from anon, authenticated;
grant all on public.product_watch_snapshots to service_role;

-- Browsers register web push tokens next to the mobile ones.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.customer_push_tokens'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%platform%'
  loop
    execute format('alter table public.customer_push_tokens drop constraint %I', constraint_name);
  end loop;
  alter table public.customer_push_tokens
    add constraint customer_push_tokens_platform_check check (platform in ('android', 'ios', 'web'));
end $$;
