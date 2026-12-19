-- The link trigger runs on both orders and order_items. PL/pgSQL cannot read
-- NEW.order_id on an orders row even inside a CASE branch, so pick the field by
-- table with IF, and never let a linking problem stop an order from being placed.
create or replace function public.eoffice_on_order_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_order uuid;
begin
  if tg_table_name = 'orders' then v_order := new.id; else v_order := new.order_id; end if;
  begin
    perform public.eoffice_sync_order(v_order);
  exception when others then
    raise warning 'e-Office could not link order %: %', v_order, sqlerrm;
  end;
  return null;
exception when others then
  raise warning 'e-Office link skipped: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.eoffice_on_order_change() from public, anon, authenticated;
