-- Security: functions that act on other people's data are no longer callable from the public API.
--
-- wipe_user_data, delete_farm_cascade and the agent claim/commission functions are SECURITY DEFINER
-- and did not check who was calling, so any signed-in account could run them through
-- /rest/v1/rpc/... for any user or farm. Only the server (service role) may run them now.
revoke execute on function public.wipe_user_data(uuid, text) from public, anon, authenticated;
revoke execute on function public.delete_farm_cascade(uuid) from public, anon, authenticated;
revoke execute on function public.claim_order(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.complete_order_claim(uuid) from public, anon, authenticated;
revoke execute on function public.calculate_order_commission(uuid, uuid) from public, anon, authenticated;

-- Trigger functions run from their triggers; nobody needs to call them directly.
revoke execute on function public.copy_requested_delivery_time() from public, anon, authenticated;
revoke execute on function public.snapshot_order_item_unit() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Pin the search path so a caller cannot shadow the tables these functions use.
alter function public.wipe_user_data(uuid, text) set search_path = public;
alter function public.delete_farm_cascade(uuid) set search_path = public;
alter function public.claim_order(uuid, uuid) set search_path = public;
alter function public.complete_order_claim(uuid) set search_path = public;
alter function public.calculate_order_commission(uuid, uuid) set search_path = public;
alter function public.place_order(uuid, text, jsonb, integer, numeric, double precision, double precision) set search_path = public;
alter function public.sync_order_status() set search_path = public;
alter function public.return_stock_on_cancel() set search_path = public;
alter function public.unit_load_kg(text) set search_path = public;
