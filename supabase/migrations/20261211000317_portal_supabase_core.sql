create schema if not exists portal_private;
revoke all on schema portal_private from public;
grant usage on schema portal_private to authenticated;

create table public.tcet_profiles (
  user_id uuid primary key references auth.users on delete cascade default auth.uid(),
  display_name text not null check (char_length(display_name) between 2 and 100),
  theme text not null default 'system' check (theme in ('light','dark','midnight','system')),
  linkedin text not null default '' check (linkedin = '' or linkedin ~ '^https://(www\.)?linkedin\.com/[^[:space:]@]+$'),
  instagram text not null default '' check (instagram = '' or instagram ~ '^https://(www\.)?instagram\.com/[^[:space:]@]+$'),
  facebook text not null default '' check (facebook = '' or facebook ~ '^https://((www\.|m\.)?facebook\.com|(www\.)?fb\.com)/[^[:space:]@]+$'),
  reddit text not null default '' check (reddit = '' or reddit ~ '^https://(www\.|old\.)?reddit\.com/[^[:space:]@]+$')
);
create table public.tcet_enrollment (
  user_id uuid primary key references auth.users on delete cascade default auth.uid(),
  branch text not null check (char_length(branch) between 2 and 50),
  semester text not null check (semester in ('Sem 1','Sem 2')),
  division text not null check (char_length(division) between 1 and 20),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  created_at timestamptz not null default now()
);
create table public.tcet_partners (
  user_id uuid primary key references auth.users on delete cascade default auth.uid(),
  partner_id text not null unique default ('DED_SHANA_' || upper(left(replace(gen_random_uuid()::text, '-', ''), 16))),
  created_at timestamptz not null default now()
);
create table public.tcet_wallets (
  user_id uuid primary key references auth.users on delete cascade,
  balance_coins integer not null default 0 check (balance_coins >= 0)
);
create table public.tcet_services (
  id text primary key,
  title text not null,
  price_coins integer check (price_coins is null or price_coins > 0),
  active boolean not null default true,
  sort_order integer not null
);
insert into public.tcet_services values
  ('maths','Mathematics Tutorials Completion',200,true,10),
  ('journal','Journal Completion',300,true,20),
  ('egd','EGD Drawing Completion',700,true,30),
  ('workshop','Workshop Print Pack',100,true,40),
  ('em','Engineering Mechanics Completion',400,true,50),
  ('certification','Certification Completion',null,true,60);
create table public.tcet_orders (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users,
  partner_id uuid references public.tcet_partners(user_id),
  service_id text not null references public.tcet_services,
  detail text not null,
  total_coins integer not null check (total_coins > 0),
  partner_share_paise integer generated always as (total_coins * 60) stored,
  idempotency_key uuid not null,
  status text not null default 'requested' check (status in ('requested','confirmed','in_progress','ready','collected','rejected','cancelled')),
  created_at timestamptz not null default now(),
  unique (student_id,idempotency_key),
  check (partner_id is null or partner_id <> student_id)
);
create index tcet_orders_partner_idx on public.tcet_orders (partner_id);
create table public.tcet_wallet_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  amount_coins integer not null check (amount_coins <> 0),
  order_id uuid references public.tcet_orders,
  kind text not null check (kind in ('purchase','refund','topup')),
  created_at timestamptz not null default now(),
  unique (order_id,kind)
);

create function portal_private.is_student() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users
    where id = auth.uid() and email_confirmed_at is not null
    and lower(email) ~ '^[^@[:space:]]+@tcetmumbai\.in$');
$$;
create function portal_private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u join auth.identities i on i.user_id = u.id
    where u.id = auth.uid() and lower(u.email) = 'admin@skillsetgoedutech.is'
    and u.email_confirmed_at is not null and i.provider = 'google'
    and auth.jwt()->'app_metadata'->>'provider' = 'google'
    and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
  );
$$;
create function portal_private.is_approved() returns boolean
language sql stable security definer set search_path = ''
as $$
  select portal_private.is_student() and exists (
    select 1 from public.tcet_enrollment where user_id = auth.uid() and status = 'approved'
  );
$$;
revoke all on function portal_private.is_student(), portal_private.is_admin(), portal_private.is_approved() from public;
grant execute on function portal_private.is_student(), portal_private.is_admin(), portal_private.is_approved() to authenticated;

alter table public.tcet_profiles enable row level security;
alter table public.tcet_enrollment enable row level security;
alter table public.tcet_partners enable row level security;
alter table public.tcet_wallets enable row level security;
alter table public.tcet_services enable row level security;
alter table public.tcet_orders enable row level security;
alter table public.tcet_wallet_entries enable row level security;

revoke all on public.tcet_profiles, public.tcet_enrollment, public.tcet_partners, public.tcet_wallets,
  public.tcet_services, public.tcet_orders, public.tcet_wallet_entries from anon, authenticated;
grant select on public.tcet_profiles, public.tcet_enrollment, public.tcet_partners, public.tcet_wallets,
  public.tcet_services, public.tcet_orders, public.tcet_wallet_entries to authenticated;
grant insert (user_id,display_name,theme,linkedin,instagram,facebook,reddit),
  update (display_name,theme,linkedin,instagram,facebook,reddit)
  on public.tcet_profiles to authenticated;
grant insert (branch,semester,division), update (status) on public.tcet_enrollment to authenticated;
grant insert (user_id) on public.tcet_partners to authenticated;

create policy profile_read on public.tcet_profiles for select to authenticated using (user_id = (select auth.uid()) and (select portal_private.is_approved()));
create policy profile_create on public.tcet_profiles for insert to authenticated with check (user_id = (select auth.uid()) and (select portal_private.is_approved()));
create policy profile_edit on public.tcet_profiles for update to authenticated using (user_id = (select auth.uid()) and (select portal_private.is_approved())) with check (user_id = (select auth.uid()) and (select portal_private.is_approved()));
create policy enrollment_read on public.tcet_enrollment for select to authenticated using ((user_id = (select auth.uid()) and (select portal_private.is_student())) or (select portal_private.is_admin()));
create policy enrollment_request on public.tcet_enrollment for insert to authenticated with check (user_id = (select auth.uid()) and status = 'pending' and (select portal_private.is_student()));
create policy enrollment_review on public.tcet_enrollment for update to authenticated using ((select portal_private.is_admin())) with check ((select portal_private.is_admin()));
create policy partner_read on public.tcet_partners for select to authenticated using ((user_id = (select auth.uid()) and (select portal_private.is_approved())) or (select portal_private.is_admin()));
create policy partner_join on public.tcet_partners for insert to authenticated with check (user_id = (select auth.uid()) and (select portal_private.is_approved()));
create policy wallet_read on public.tcet_wallets for select to authenticated using ((user_id = (select auth.uid()) and (select portal_private.is_approved())) or (select portal_private.is_admin()));
create policy services_read on public.tcet_services for select to authenticated using ((active and (select portal_private.is_approved())) or (select portal_private.is_admin()));
create policy orders_read on public.tcet_orders for select to authenticated using (((student_id = (select auth.uid()) or partner_id = (select auth.uid())) and (select portal_private.is_approved())) or (select portal_private.is_admin()));
create policy ledger_read on public.tcet_wallet_entries for select to authenticated using ((user_id = (select auth.uid()) and (select portal_private.is_approved())) or (select portal_private.is_admin()));

create function public.tcet_access() returns text language sql stable security invoker set search_path = ''
as $$ select case when portal_private.is_admin() then 'admin'
  when portal_private.is_student() then coalesce((select status from public.tcet_enrollment where user_id = auth.uid()), 'student')
  else 'ineligible' end $$;
revoke all on function public.tcet_access() from public;
grant execute on function public.tcet_access() to authenticated;

-- Keep the privileged transaction private and expose a caller-scoped invoker wrapper.
create function portal_private.place_standard(p_service text,p_detail text,p_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_price integer; v_order uuid; v_previous public.tcet_orders;
begin
  if v_uid is null or not portal_private.is_approved() then raise insufficient_privilege; end if;
  if p_key is null or char_length(trim(coalesce(p_detail,''))) not between 1 and 500 then raise exception 'Enter a subject or order detail'; end if;
  perform 1 from public.tcet_wallets where user_id=v_uid for update;
  select * into v_previous from public.tcet_orders where student_id=v_uid and idempotency_key=p_key;
  if found then
    if v_previous.service_id<>p_service or v_previous.detail<>trim(p_detail) then raise exception 'Checkout was already used'; end if;
    return v_previous.id;
  end if;
  select price_coins into v_price from public.tcet_services where id=p_service and active;
  if v_price is null or p_service in ('journal','workshop','em') then raise exception 'This service requires a confirmed quote'; end if;
  update public.tcet_wallets set balance_coins=balance_coins-v_price where user_id=v_uid and balance_coins>=v_price;
  if not found then raise exception 'Insufficient Smash Coins'; end if;
  insert into public.tcet_orders(student_id,service_id,detail,total_coins,idempotency_key)
    values(v_uid,p_service,trim(p_detail),v_price,p_key) returning id into v_order;
  insert into public.tcet_wallet_entries(user_id,amount_coins,order_id,kind) values(v_uid,-v_price,v_order,'purchase');
  return v_order;
end $$;
revoke all on function portal_private.place_standard(text,text,uuid) from public;
grant execute on function portal_private.place_standard(text,text,uuid) to authenticated;
create function public.tcet_place_standard(p_service text,p_detail text,p_key uuid) returns uuid
language sql security invoker set search_path = ''
as $$ select portal_private.place_standard(p_service,p_detail,p_key) $$;
revoke all on function public.tcet_place_standard(text,text,uuid) from public;
grant execute on function public.tcet_place_standard(text,text,uuid) to authenticated;
