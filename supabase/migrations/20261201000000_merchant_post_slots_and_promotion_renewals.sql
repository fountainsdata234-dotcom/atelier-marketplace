begin;

insert into public.marketplace_abuse_rate_config (action, window_seconds, account_limit, session_limit)
values ('payment_initialize', 3600, 10, 10)
on conflict (action) do update
set window_seconds = excluded.window_seconds,
    account_limit = excluded.account_limit,
    session_limit = excluded.session_limit;

alter table public.profiles
  add column if not exists post_slots_purchased integer not null default 0
    check (post_slots_purchased >= 0);

create index if not exists posts_active_author_slot_count_idx
  on public.posts (author_id)
  where deleted_at is null;

create table if not exists public.post_slot_payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 50),
  amount bigint not null check (amount = quantity * 5000),
  currency text not null default 'NGN' check (currency = 'NGN'),
  status text not null default 'pending'
    check (status in ('pending', 'successful', 'failed', 'refunded')),
  email text not null default '',
  provider_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.post_slot_payments enable row level security;
revoke all on table public.post_slot_payments from public, anon, authenticated;
grant all on table public.post_slot_payments to service_role;

create or replace function public.activate_post_slot_payment(
  p_reference text,
  p_provider_data jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.post_slot_payments%rowtype;
  v_slots integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for post slot fulfillment' using errcode = '42501';
  end if;

  if nullif(btrim(p_reference), '') is null then
    raise exception 'A payment reference is required' using errcode = '22023';
  end if;

  select *
  into v_payment
  from public.post_slot_payments
  where reference = p_reference
  for update;

  if not found then
    raise exception 'Post slot payment does not exist' using errcode = 'P0002';
  end if;

  select post_slots_purchased
  into v_slots
  from public.profiles
  where id = v_payment.user_id
  for update;

  if not found then
    raise exception 'Post slot owner profile does not exist' using errcode = 'P0002';
  end if;

  if v_payment.status in ('successful', 'refunded') then
    return v_slots;
  end if;

  if v_payment.status <> 'pending' then
    raise exception 'Post slot payment is not fulfillable' using errcode = '22023';
  end if;

  if coalesce(p_provider_data->>'reference', '') <> p_reference
    or coalesce(p_provider_data->>'amount', '') !~ '^[0-9]+$'
    or upper(coalesce(p_provider_data->>'currency', '')) <> v_payment.currency
    or lower(coalesce(p_provider_data->>'status', '')) <> 'success' then
    raise exception 'Post slot provider payment details do not match' using errcode = '22023';
  end if;
  if (p_provider_data->>'amount')::bigint <> v_payment.amount then
    raise exception 'Post slot provider amount does not match' using errcode = '22023';
  end if;

  update public.profiles
  set post_slots_purchased = post_slots_purchased + v_payment.quantity,
      updated_at = now()
  where id = v_payment.user_id
  returning post_slots_purchased into v_slots;

  update public.post_slot_payments
  set status = 'successful',
      provider_data = coalesce(p_provider_data, '{}'::jsonb),
      updated_at = now()
  where id = v_payment.id;

  return v_slots;
end;
$$;

revoke all on function public.activate_post_slot_payment(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.activate_post_slot_payment(text, jsonb)
  to service_role;

create or replace function public.activate_premium_payment(
  p_reference text,
  p_duration_days integer,
  p_provider_data jsonb default '{}'::jsonb
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.premium_payments%rowtype;
  v_existing_expiry timestamptz;
  v_expires_at timestamptz;
  v_expected_amount bigint;
  v_expected_days integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for promotion fulfillment' using errcode = '42501';
  end if;

  select *
  into v_payment
  from public.premium_payments
  where reference = p_reference
  for update;

  if not found then
    raise exception 'Promotion payment does not exist' using errcode = 'P0002';
  end if;

  select promotion_expires_at
  into v_existing_expiry
  from public.profiles
  where id = v_payment.user_id
  for update;

  if not found then
    raise exception 'Promotion owner profile does not exist' using errcode = 'P0002';
  end if;

  if v_payment.status = 'refunded' then
    return null;
  end if;

  if v_payment.status = 'successful' then
    return v_payment.expires_at;
  end if;

  case v_payment.plan_id
    when 'starter' then
      v_expected_amount := 500000;
      v_expected_days := 30;
    when 'professional' then
      v_expected_amount := 2500000;
      v_expected_days := 180;
    when 'premium' then
      v_expected_amount := 5000000;
      v_expected_days := 365;
    else
      raise exception 'Unknown promotion plan' using errcode = '22023';
  end case;

  if v_payment.status <> 'pending'
    or v_payment.amount <> v_expected_amount
    or v_payment.currency <> 'NGN'
    or p_duration_days <> v_expected_days then
    raise exception 'Promotion payment terms do not match' using errcode = '22023';
  end if;
  if coalesce(p_provider_data->>'reference', '') <> p_reference
    or coalesce(p_provider_data->>'amount', '') !~ '^[0-9]+$'
    or upper(coalesce(p_provider_data->>'currency', '')) <> v_payment.currency
    or lower(coalesce(p_provider_data->>'status', '')) <> 'success' then
    raise exception 'Promotion provider payment details do not match' using errcode = '22023';
  end if;
  if (p_provider_data->>'amount')::bigint <> v_payment.amount then
    raise exception 'Promotion provider amount does not match' using errcode = '22023';
  end if;

  v_expires_at := greatest(now(), coalesce(v_existing_expiry, now()))
    + make_interval(days => v_expected_days);

  update public.premium_payments
  set status = 'successful',
      activated_at = now(),
      expires_at = v_expires_at,
      provider_data = coalesce(p_provider_data, '{}'::jsonb),
      updated_at = now()
  where id = v_payment.id;

  update public.profiles
  set is_promoted = true,
      promotion_expires_at = v_expires_at,
      updated_at = now()
  where id = v_payment.user_id;

  return v_expires_at;
end;
$$;

revoke all on function public.activate_premium_payment(text, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.activate_premium_payment(text, integer, jsonb)
  to service_role;

create or replace function public.enforce_post_slot_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchased_slots integer;
  v_active_posts bigint;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.author_id = new.author_id and old.deleted_at is null then
      return new;
    end if;
  end if;

  select post_slots_purchased
  into v_purchased_slots
  from public.profiles
  where id = new.author_id
  for update;

  if not found then
    raise exception 'POST_SLOT_OWNER_PROFILE_MISSING' using errcode = 'P0001';
  end if;

  select count(*)
  into v_active_posts
  from public.posts
  where author_id = new.author_id
    and deleted_at is null
    and id <> new.id;

  if v_active_posts >= 20 + v_purchased_slots then
    raise exception 'POST_SLOT_LIMIT_REACHED' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_post_slot_quota() from public, anon, authenticated;
grant execute on function public.enforce_post_slot_quota() to service_role;

drop trigger if exists enforce_post_slot_quota on public.posts;
create trigger enforce_post_slot_quota
  before insert or update of author_id, deleted_at
  on public.posts
  for each row
  execute function public.enforce_post_slot_quota();

commit;
