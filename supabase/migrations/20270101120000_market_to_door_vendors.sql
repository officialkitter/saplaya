-- Market to door: market vendors sell through Saplaya beside farms.
-- A vendor is a supplier whose channel is 'market'. Everything a farm already has (listings,
-- supplier orders, the seller portal, team members) works for vendors unchanged.
-- Additive only: existing suppliers and applications stay farms.

alter table public.suppliers
  add column if not exists channel text not null default 'farm',
  add column if not exists market_name text,
  add column if not exists stall_number text,
  add column if not exists hub_id uuid references public.regional_hubs(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'suppliers_channel_check') then
    alter table public.suppliers add constraint suppliers_channel_check check (channel in ('farm', 'market'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'suppliers_market_fields_length') then
    alter table public.suppliers add constraint suppliers_market_fields_length
      check (char_length(coalesce(market_name, '')) <= 120 and char_length(coalesce(stall_number, '')) <= 40);
  end if;
end $$;

create index if not exists suppliers_channel_idx on public.suppliers (channel, status);

alter table public.supplier_applications
  add column if not exists channel text not null default 'farm',
  add column if not exists market_name text,
  add column if not exists stall_number text,
  add column if not exists hub_id uuid references public.regional_hubs(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'supplier_applications_channel_check') then
    alter table public.supplier_applications add constraint supplier_applications_channel_check check (channel in ('farm', 'market'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'supplier_applications_market_fields_length') then
    alter table public.supplier_applications add constraint supplier_applications_market_fields_length
      check (char_length(coalesce(market_name, '')) <= 120 and char_length(coalesce(stall_number, '')) <= 40);
  end if;
end $$;

comment on column public.suppliers.channel is 'farm = Farm to door (farms and packers); market = Market to door (market vendors).';
comment on column public.suppliers.market_name is 'Market a vendor trades in, for example Kariakoo. Vendors only.';
comment on column public.suppliers.stall_number is 'Stall or shop number inside the market. Vendors only.';
