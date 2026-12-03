-- My List: grocery lists, wishlist and sharing. Additive only.
-- Run after 20261203100000_customer_web_accounts.sql.

create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null default 'list' check (kind in ('list', 'wishlist')),
  share_token_hash text unique,
  share_role text check (share_role in ('viewer', 'editor')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists shopping_lists_one_wishlist on public.shopping_lists (owner_id) where kind = 'wishlist';
create index if not exists shopping_lists_owner_idx on public.shopping_lists (owner_id, updated_at desc);

create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  qty numeric not null default 1 check (qty > 0 and qty <= 10000),
  unit text not null default '' check (char_length(unit) <= 20),
  note text not null default '' check (char_length(note) <= 300),
  checked boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists shopping_list_items_list_idx on public.shopping_list_items (list_id, position);
create index if not exists shopping_list_items_product_idx on public.shopping_list_items (product_id) where product_id is not null;

create table if not exists public.shopping_list_members (
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  joined_at timestamptz not null default now(),
  primary key (list_id, customer_id)
);
create index if not exists shopping_list_members_customer_idx on public.shopping_list_members (customer_id);

alter table public.shopping_lists enable row level security;
alter table public.shopping_list_items enable row level security;
alter table public.shopping_list_members enable row level security;

-- Membership check that does not recurse through RLS.
create or replace function public.shopping_list_role(p_list uuid, p_customer uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when exists (select 1 from public.shopping_lists where id = p_list and owner_id = p_customer) then 'owner'
    else (select role from public.shopping_list_members where list_id = p_list and customer_id = p_customer)
  end
$$;
revoke all on function public.shopping_list_role(uuid, uuid) from public, anon;
grant execute on function public.shopping_list_role(uuid, uuid) to authenticated, service_role;

drop policy if exists "list members read lists" on public.shopping_lists;
create policy "list members read lists" on public.shopping_lists for select to authenticated
  using (public.shopping_list_role(id, (select public.current_customer_auth_user_id())) is not null);
drop policy if exists "owners manage lists" on public.shopping_lists;
create policy "owners manage lists" on public.shopping_lists for all to authenticated
  using (owner_id = (select public.current_customer_auth_user_id()))
  with check (owner_id = (select public.current_customer_auth_user_id()));

drop policy if exists "list members read items" on public.shopping_list_items;
create policy "list members read items" on public.shopping_list_items for select to authenticated
  using (public.shopping_list_role(list_id, (select public.current_customer_auth_user_id())) is not null);
drop policy if exists "list editors write items" on public.shopping_list_items;
create policy "list editors write items" on public.shopping_list_items for all to authenticated
  using (public.shopping_list_role(list_id, (select public.current_customer_auth_user_id())) in ('owner', 'editor'))
  with check (public.shopping_list_role(list_id, (select public.current_customer_auth_user_id())) in ('owner', 'editor'));

drop policy if exists "members read memberships" on public.shopping_list_members;
create policy "members read memberships" on public.shopping_list_members for select to authenticated
  using (
    customer_id = (select public.current_customer_auth_user_id())
    or public.shopping_list_role(list_id, (select public.current_customer_auth_user_id())) = 'owner'
  );
drop policy if exists "members leave lists" on public.shopping_list_members;
create policy "members leave lists" on public.shopping_list_members for delete to authenticated
  using (customer_id = (select public.current_customer_auth_user_id()));

-- Saves a whole list (name + ordered items) atomically. Owners create/rename; editors edit items.
-- Returns the list id, or raises when the actor may not write.
create or replace function public.save_shopping_list(p_actor uuid, p_list jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid := (p_list ->> 'id')::uuid;
  v_kind text := coalesce(p_list ->> 'kind', 'list');
  v_role text;
  v_existing uuid;
begin
  if v_kind = 'wishlist' then
    select id into v_existing from public.shopping_lists where owner_id = p_actor and kind = 'wishlist';
    if v_existing is not null then v_id := v_existing; end if;
  end if;

  v_role := public.shopping_list_role(v_id, p_actor);
  if v_role is null then
    if exists (select 1 from public.shopping_lists where id = v_id) then
      raise exception 'not allowed';
    end if;
    if (select count(*) from public.shopping_lists where owner_id = p_actor) >= 50 then
      raise exception 'list limit reached';
    end if;
    insert into public.shopping_lists (id, owner_id, name, kind, updated_by)
    values (v_id, p_actor, left(coalesce(nullif(trim(p_list ->> 'name'), ''), 'My list'), 60), v_kind, p_actor);
  elsif v_role = 'viewer' then
    raise exception 'not allowed';
  else
    update public.shopping_lists
      set name = case when v_role = 'owner' and v_kind <> 'wishlist' then left(coalesce(nullif(trim(p_list ->> 'name'), ''), name), 60) else name end,
          updated_by = p_actor,
          updated_at = now()
      where id = v_id;
  end if;

  if jsonb_array_length(coalesce(p_list -> 'items', '[]'::jsonb)) > 300 then
    raise exception 'too many items';
  end if;

  delete from public.shopping_list_items where list_id = v_id;
  insert into public.shopping_list_items (id, list_id, product_id, name, qty, unit, note, checked, position)
  select
    coalesce((item ->> 'id')::uuid, gen_random_uuid()),
    v_id,
    case when exists (select 1 from public.products p where p.id = (item ->> 'product_id')::uuid) then (item ->> 'product_id')::uuid end,
    left(item ->> 'name', 120),
    least(greatest(coalesce((item ->> 'qty')::numeric, 1), 0.01), 10000),
    left(coalesce(item ->> 'unit', ''), 20),
    left(coalesce(item ->> 'note', ''), 300),
    coalesce((item ->> 'checked')::boolean, false),
    ordinality - 1
  from jsonb_array_elements(coalesce(p_list -> 'items', '[]'::jsonb)) with ordinality as t(item, ordinality)
  where coalesce(trim(item ->> 'name'), '') <> '';
  return v_id;
end $$;
revoke all on function public.save_shopping_list(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_shopping_list(uuid, jsonb) to service_role;

-- Guest → account merge does not move lists: guest lists live in the browser and are uploaded on sign-in.
