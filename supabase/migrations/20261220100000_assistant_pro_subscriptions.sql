-- Saplaya Pro: a monthly pass for the assistant, paid through the payment gateway (Pesapal),
-- plus daily usage counters so the free Standard assistant has fair limits.

create table if not exists public.assistant_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'pro' check (plan = 'pro'),
  current_period_end timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.assistant_subscriptions is 'Saplaya Pro passes. Pro is active while current_period_end is in the future.';

create table if not exists public.subscription_payments (
  transaction_ref text primary key check (transaction_ref ~ '^pro-[0-9a-f-]{36}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null default 'pro' check (plan = 'pro'),
  days integer not null check (days between 1 and 366),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null default 'TZS',
  provider text not null,
  gateway_transaction_id text,
  redirect_url text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists subscription_payments_user_idx on public.subscription_payments (user_id, created_at desc);
create unique index if not exists subscription_payments_gateway_idx on public.subscription_payments (provider, gateway_transaction_id) where gateway_transaction_id is not null;
comment on table public.subscription_payments is 'Payments for Saplaya Pro passes. A paid row extends the pass once.';

create table if not exists public.assistant_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  messages integer not null default 0,
  voice integer not null default 0,
  primary key (user_id, day)
);
comment on table public.assistant_usage is 'Assistant messages per shopper per day (Africa/Dar_es_Salaam), for the Standard daily limits.';

alter table public.assistant_subscriptions enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.assistant_usage enable row level security;
-- No policies: only the API (service role) reads and writes these tables.

/**
 * Counts one assistant message for today, unless it would pass a limit (null = no limit).
 * Returns { allowed, messages, voice }. Atomic, so parallel messages cannot pass the limit.
 */
create or replace function public.claim_assistant_turn(
  p_user uuid, p_day date, p_voice boolean, p_message_limit integer, p_voice_limit integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.assistant_usage;
begin
  insert into public.assistant_usage (user_id, day) values (p_user, p_day) on conflict do nothing;
  select * into v_row from public.assistant_usage where user_id = p_user and day = p_day for update;
  if (p_message_limit is not null and v_row.messages >= p_message_limit)
     or (p_voice and p_voice_limit is not null and v_row.voice >= p_voice_limit) then
    return jsonb_build_object('allowed', false, 'messages', v_row.messages, 'voice', v_row.voice);
  end if;
  update public.assistant_usage
     set messages = messages + 1, voice = voice + case when p_voice then 1 else 0 end
   where user_id = p_user and day = p_day
  returning * into v_row;
  return jsonb_build_object('allowed', true, 'messages', v_row.messages, 'voice', v_row.voice);
end;
$$;

/**
 * Marks a Pro payment paid and extends the pass by its days, once. Returns the new end, or null
 * when the payment was already settled or the amount does not match.
 */
create or replace function public.activate_pro_payment(p_ref text, p_gateway_id text, p_amount numeric, p_currency text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.subscription_payments;
  v_end timestamptz;
begin
  select * into v_payment from public.subscription_payments where transaction_ref = p_ref for update;
  if not found or v_payment.status = 'paid' then return null; end if;
  if v_payment.gateway_transaction_id is distinct from p_gateway_id then return null; end if;
  if p_amount is null or p_amount < v_payment.amount or upper(coalesce(p_currency, v_payment.currency)) <> upper(v_payment.currency) then
    return null;
  end if;
  update public.subscription_payments set status = 'paid', paid_at = now() where transaction_ref = p_ref;
  insert into public.assistant_subscriptions as s (user_id, current_period_end)
  values (v_payment.user_id, now() + make_interval(days => v_payment.days))
  on conflict (user_id) do update
    set current_period_end = greatest(s.current_period_end, now()) + make_interval(days => v_payment.days),
        updated_at = now()
  returning current_period_end into v_end;
  return v_end;
end;
$$;

revoke all on function public.claim_assistant_turn(uuid, date, boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.activate_pro_payment(text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.claim_assistant_turn(uuid, date, boolean, integer, integer) to service_role;
grant execute on function public.activate_pro_payment(text, text, numeric, text) to service_role;
