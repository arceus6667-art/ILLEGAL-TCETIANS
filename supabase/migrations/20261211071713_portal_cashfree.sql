create table public.tcet_payment_intents (
  id uuid primary key,
  user_id uuid not null references auth.users,
  amount_inr integer not null check (amount_inr between 10 and 5000),
  environment text not null check (environment in ('sandbox','production')),
  status text not null default 'pending' check (status in ('pending','credited')),
  payment_id text unique,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
alter table public.tcet_payment_intents enable row level security;
alter table public.tcet_wallet_entries add column payment_intent_id uuid unique references public.tcet_payment_intents;
revoke all on public.tcet_payment_intents from public, anon, authenticated;
grant select, insert, update on public.tcet_payment_intents to service_role;

create function public.tcet_wallet_checkout_allowed() returns boolean
language sql stable security invoker set search_path = ''
as $$ select portal_private.is_approved() $$;
revoke all on function public.tcet_wallet_checkout_allowed() from public;
grant execute on function public.tcet_wallet_checkout_allowed() to authenticated;

-- Sandbox intents are settled for testing but never add spendable coins.
create function public.tcet_settle_cashfree(p_intent uuid, p_payment text, p_paise integer, p_environment text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v public.tcet_payment_intents;
begin
  select * into v from public.tcet_payment_intents where id=p_intent for update;
  if not found or v.environment <> p_environment or v.amount_inr * 100 <> p_paise
    or p_payment is null or p_payment !~ '^[0-9]{1,64}$' then
    raise exception 'Payment does not match the intent';
  end if;
  if v.status='credited' then
    if v.payment_id <> p_payment then raise exception 'Intent credited using different payment'; end if;
    return false;
  end if;
  update public.tcet_payment_intents set status='credited',payment_id=p_payment,settled_at=now() where id=p_intent;
  if v.environment='production' then
    insert into public.tcet_wallets(user_id,balance_coins) values(v.user_id,v.amount_inr)
      on conflict(user_id) do update set balance_coins=tcet_wallets.balance_coins+excluded.balance_coins;
    insert into public.tcet_wallet_entries(user_id,amount_coins,kind,payment_intent_id) values(v.user_id,v.amount_inr,'topup',v.id);
  end if;
  return true;
end $$;
revoke all on function public.tcet_settle_cashfree(uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.tcet_settle_cashfree(uuid,text,integer,text) to service_role;
