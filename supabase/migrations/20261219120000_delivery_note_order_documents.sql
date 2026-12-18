-- Delivery note (memo) for paid checkouts, and a marker so the receipt and invoice email goes out once.
-- Additive only.

alter table public.checkout_payments add column if not exists special_instructions text;
alter table public.orders add column if not exists documents_emailed_at timestamptz;

comment on column public.orders.special_instructions is 'Delivery note from the shopper, such as "Call when you arrive".';
comment on column public.orders.documents_emailed_at is 'When the receipt and invoice email was sent to contact_email (set before sending, cleared if sending fails).';

-- A paid order takes the delivery time and note the shopper gave when the payment settles.
create or replace function public.copy_requested_delivery_time() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.order_id is not null and old.order_id is null
     and (new.requested_delivery_at is not null or nullif(btrim(new.special_instructions), '') is not null) then
    update public.orders
       set requested_delivery_at = coalesce(new.requested_delivery_at, requested_delivery_at),
           special_instructions = coalesce(nullif(btrim(new.special_instructions), ''), special_instructions)
     where id = new.order_id;
  end if;
  return new;
end $$;
