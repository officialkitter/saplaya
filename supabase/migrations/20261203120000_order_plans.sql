-- Order planning: one-off and repeating planned orders. Additive only.
-- Run after 20261203110000_shopping_lists.sql.

create table if not exists public.order_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  cadence text not null default 'once' check (cadence in ('once', 'weekly', 'biweekly')),
  next_run_on date not null,
  delivery_window text not null default 'morning' check (char_length(delivery_window) <= 12),
  mode text not null default 'retail' check (mode in ('retail', 'wholesale')),
  budget numeric check (budget is null or budget >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled', 'completed')),
  source_list_id uuid references public.shopping_lists(id) on delete set null,
  last_quote jsonb,
  last_quoted_at timestamptz,
  reminded_for date,
  confirmed_for date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists order_plans_customer_idx on public.order_plans (customer_id, next_run_on);
create index if not exists order_plans_due_idx on public.order_plans (next_run_on) where status = 'active';

create table if not exists public.order_plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.order_plans(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  qty numeric not null check (qty > 0 and qty <= 10000),
  unit text not null default '' check (char_length(unit) <= 20),
  position int not null default 0
);
create index if not exists order_plan_items_plan_idx on public.order_plan_items (plan_id, position);

alter table public.order_plans enable row level security;
alter table public.order_plan_items enable row level security;

drop policy if exists "customers read own plans" on public.order_plans;
create policy "customers read own plans" on public.order_plans for select to authenticated
  using (customer_id = (select public.current_customer_auth_user_id()));
drop policy if exists "customers read own plan items" on public.order_plan_items;
create policy "customers read own plan items" on public.order_plan_items for select to authenticated
  using (exists (select 1 from public.order_plans p where p.id = plan_id and p.customer_id = (select public.current_customer_auth_user_id())));
-- Writes go through the API (service role), which validates dates, cadence and items.
