-- Saplaya e-Office: internal intake, market procurement and fulfilment.
-- Additive only. Every table is reached through the API (service role); RLS is on with no policies.

create extension if not exists pgcrypto;

-- Regional hubs. A team member with a restricted operation scope sees only hubs in their regions.
create table if not exists public.regional_hubs (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2,6}$'),
  name text not null,
  region_name text not null,
  morning_cutoff time not null default '10:00',
  margin_floor_pct numeric(5,2) not null default 15 check (margin_floor_pct between 0 and 90),
  default_delivery_fee integer not null default 0 check (default_delivery_fee >= 0),
  -- Category -> market zone, e.g. {"Vegetables": "Fresh produce"}.
  market_zones jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.regional_hubs (code, name, region_name, market_zones) values
  ('DOD', 'Dodoma hub', 'Dodoma', '{"Vegetables":"Fresh produce","Leafy greens":"Fresh produce","Herbs":"Fresh produce","Root vegetables":"Fresh produce","Fruit":"Fruit","Grains":"Grains and flour","Flour":"Grains and flour","Legumes":"Grains and flour","Cooking essentials":"Dry goods","Dried foods":"Dry goods","Spices":"Spices","Nuts":"Dry goods","Seeds":"Dry goods"}'),
  ('DAR', 'Dar es Salaam hub', 'Dar es Salaam', '{"Vegetables":"Fresh produce","Leafy greens":"Fresh produce","Herbs":"Fresh produce","Root vegetables":"Fresh produce","Fruit":"Fruit","Grains":"Grains and flour","Flour":"Grains and flour","Legumes":"Grains and flour","Cooking essentials":"Dry goods","Dried foods":"Dry goods","Spices":"Spices","Nuts":"Dry goods","Seeds":"Dry goods"}')
on conflict (code) do nothing;

create sequence if not exists public.eoffice_quote_seq start 1001;

create table if not exists public.eoffice_quotes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('EQ-' || nextval('public.eoffice_quote_seq')),
  hub_id uuid not null references public.regional_hubs(id),
  status text not null default 'quoted' check (status in ('quoted','accepted','procuring','procured','packed','dispatched','delivered','cancelled')),
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  customer_phone text not null check (char_length(customer_phone) between 7 and 20),
  customer_email text,
  delivery_area text not null check (char_length(delivery_area) between 2 and 120),
  delivery_address text,
  delivery_window text not null default 'morning' check (delivery_window in ('morning','evening')),
  delivery_date date not null,
  delivery_fee integer not null default 0 check (delivery_fee >= 0),
  subtotal integer not null default 0 check (subtotal >= 0),
  source text not null default 'manual' check (source in ('text','image','manual')),
  source_text text,
  ai_extraction jsonb,
  notes text,
  created_by uuid not null,
  created_by_name text not null,
  accepted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists eoffice_quotes_hub_status_idx on public.eoffice_quotes (hub_id, status, delivery_date);

create table if not exists public.procurement_batches (
  id uuid primary key default gen_random_uuid(),
  hub_id uuid not null references public.regional_hubs(id),
  batch_date date not null,
  run text not null default 'morning' check (run in ('morning','evening')),
  status text not null default 'buying' check (status in ('buying','split','cancelled')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  split_at timestamptz,
  unique (hub_id, batch_date, run)
);

create table if not exists public.procurement_batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.procurement_batches(id),
  item_key text not null,
  catalog_product_id uuid,
  name text not null,
  unit text not null,
  category text not null default 'Other',
  market_zone text not null default 'General',
  total_qty numeric(12,3) not null check (total_qty > 0),
  selling_value integer not null check (selling_value >= 0),
  baseline_buy_price integer,
  actual_buy_price integer check (actual_buy_price is null or actual_buy_price >= 0),
  needs_approval boolean not null default false,
  approved_by uuid,
  approved_at timestamptz,
  procured boolean not null default false,
  procured_by uuid,
  procured_at timestamptz,
  unique (batch_id, item_key)
);

create table if not exists public.eoffice_quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.eoffice_quotes(id),
  position integer not null default 0,
  catalog_product_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  unit text not null check (char_length(unit) between 1 and 20),
  category text not null default 'Other',
  grade text,
  qty numeric(12,3) not null check (qty > 0),
  unit_price integer not null check (unit_price >= 0),
  line_total integer not null check (line_total >= 100),
  -- Off-catalog or below the storefront minimum: allowed here, still on the ledger.
  micro boolean not null default false,
  off_catalog boolean not null default false,
  batch_item_id uuid references public.procurement_batch_items(id),
  packed boolean not null default false
);
create index if not exists eoffice_quote_lines_quote_idx on public.eoffice_quote_lines (quote_id);
create index if not exists eoffice_quote_lines_batch_idx on public.eoffice_quote_lines (batch_item_id);

create table if not exists public.market_price_logs (
  id uuid primary key default gen_random_uuid(),
  hub_id uuid not null references public.regional_hubs(id),
  item_key text not null,
  catalog_product_id uuid,
  name text not null,
  unit text not null,
  market_zone text,
  price integer not null check (price >= 0),
  batch_item_id uuid references public.procurement_batch_items(id),
  logged_by uuid not null,
  logged_at timestamptz not null default now(),
  -- Set by the phone for prices logged offline, so a retried sync never doubles a row.
  offline_id text unique
);
create index if not exists market_price_logs_lookup_idx on public.market_price_logs (hub_id, item_key, logged_at desc);

-- Append-only audit trail. Each row carries the hash of the one before it, so any later edit is detectable.
create table if not exists public.audit_trails (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  action text not null,
  entity text not null,
  entity_id text not null,
  hub_id uuid,
  detail jsonb not null default '{}'::jsonb,
  -- The exact text that was hashed (everything but the previous hash), so any verifier can recompute it.
  body text not null,
  prev_hash text not null,
  hash text not null
);
create index if not exists audit_trails_entity_idx on public.audit_trails (entity, entity_id);
create index if not exists audit_trails_hub_idx on public.audit_trails (hub_id, at desc);

create or replace function public.audit_trails_chain() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_prev text;
begin
  -- One writer at a time, so the chain never forks.
  perform pg_advisory_xact_lock(hashtext('public.audit_trails'));
  select hash into v_prev from public.audit_trails order by id desc limit 1;
  new.prev_hash := coalesce(v_prev, repeat('0', 64));
  new.at := now();
  new.body := to_char(new.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' ||
    coalesce(new.actor_id::text, '') || '|' || new.actor_name || '|' || new.action || '|' || new.entity || '|' ||
    new.entity_id || '|' || coalesce(new.hub_id::text, '') || '|' || new.detail::text;
  new.hash := encode(extensions.digest(new.prev_hash || '|' || new.body, 'sha256'), 'hex');
  return new;
end $$;

create or replace function public.audit_trails_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_trails is append-only';
end $$;

drop trigger if exists audit_trails_chain on public.audit_trails;
create trigger audit_trails_chain before insert on public.audit_trails for each row execute function public.audit_trails_chain();
drop trigger if exists audit_trails_no_update on public.audit_trails;
create trigger audit_trails_no_update before update or delete on public.audit_trails for each row execute function public.audit_trails_immutable();
drop trigger if exists audit_trails_no_truncate on public.audit_trails;
create trigger audit_trails_no_truncate before truncate on public.audit_trails for each statement execute function public.audit_trails_immutable();

alter table public.regional_hubs enable row level security;
alter table public.eoffice_quotes enable row level security;
alter table public.eoffice_quote_lines enable row level security;
alter table public.procurement_batches enable row level security;
alter table public.procurement_batch_items enable row level security;
alter table public.market_price_logs enable row level security;
alter table public.audit_trails enable row level security;

-- Allow the e-Office permission names (the existing names and rules are kept as they were).
alter table public.team_roles drop constraint if exists team_roles_permissions_valid;
alter table public.team_roles add constraint team_roles_permissions_valid check (
  permissions <@ array['dashboard.view','orders.view','orders.update_status','products.view','products.edit','stock.adjust',
    'inventory.view','catalog.manage','suppliers.view_all','suppliers.manage','team.view','team.manage','settings.manage',
    'finance.view','marketing.view','stores.view','system.view','team.roles.manage','management.view','management.manage',
    'claims.view','claims.claim',
    'eoffice.intake','eoffice.procure','eoffice.approve','eoffice.dispatch','eoffice.ledger','eoffice.manage']::text[]
  and ((not (permissions && array['finance.view','marketing.view','stores.view','system.view']::text[])) or ('dashboard.view' = any (permissions)))
);

-- e-Office permissions on existing roles (added, nothing removed), and a Market runner role.
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.intake','eoffice.procure','eoffice.approve','eoffice.dispatch','eoffice.ledger','eoffice.manage']) p)
  where role_key in ('platform_owner', 'administrator', 'supervisor');
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.intake','eoffice.procure','eoffice.approve','eoffice.dispatch']) p)
  where role_key = 'platform_manager';
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.intake','eoffice.dispatch']) p)
  where role_key = 'sales-officer';
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.procure']) p)
  where role_key = 'inventory_manager';
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.ledger']) p)
  where role_key = 'finance_officer';
update public.team_roles set permissions = (select array_agg(distinct p) from unnest(permissions || array['eoffice.dispatch']) p)
  where role_key = 'driver';
insert into public.team_roles (role_key, name, department_id, scope, permissions, is_builtin)
select 'market_runner', 'Market runner', 'logistics', 'platform', array['eoffice.procure'], false
where exists (select 1 from public.team_departments where id = 'logistics')
on conflict (role_key) do nothing;
