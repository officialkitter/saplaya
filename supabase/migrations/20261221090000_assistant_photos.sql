-- Photos sent to Saplaya Intelligence: counted per day like messages and voice (Standard has a daily limit).
alter table public.assistant_usage add column if not exists images integer not null default 0;

create or replace function public.claim_assistant_images(p_user uuid, p_day date, p_count integer, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assistant_usage;
begin
  insert into public.assistant_usage (user_id, day) values (p_user, p_day) on conflict do nothing;
  select * into v_row from public.assistant_usage where user_id = p_user and day = p_day for update;
  if p_limit is not null and v_row.images + p_count > p_limit then
    return jsonb_build_object('allowed', false, 'images', v_row.images);
  end if;
  update public.assistant_usage set images = images + p_count
   where user_id = p_user and day = p_day
  returning * into v_row;
  return jsonb_build_object('allowed', true, 'images', v_row.images);
end;
$$;

revoke all on function public.claim_assistant_images(uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_assistant_images(uuid, date, integer, integer) to service_role;
