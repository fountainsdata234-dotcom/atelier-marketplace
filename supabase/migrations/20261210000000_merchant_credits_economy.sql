begin;

create table if not exists public.merchant_credit_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  purchased_credits bigint not null default 0 check (purchased_credits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.merchant_credit_bonus_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  granted_credits bigint not null check (granted_credits > 0),
  remaining_credits bigint not null check (remaining_credits >= 0 and remaining_credits <= granted_credits),
  expires_at timestamptz not null,
  source text not null,
  source_id text,
  created_at timestamptz not null default now()
);

create index if not exists merchant_credit_bonus_lots_spend_idx
  on public.merchant_credit_bonus_lots (user_id, expires_at, created_at)
  where remaining_credits > 0;

create table if not exists public.merchant_credit_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  idempotency_key text not null,
  action text not null,
  direction text not null check (direction in ('spend', 'purchased_grant', 'bonus_grant')),
  credits bigint not null check (credits >= 0),
  resource_type text,
  resource_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create table if not exists public.merchant_credit_ledger (
  id bigint generated always as identity primary key,
  operation_id uuid not null unique references public.merchant_credit_operations(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  purchased_delta bigint not null default 0,
  bonus_delta bigint not null default 0,
  bonus_allocations jsonb not null default '[]'::jsonb,
  audit_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (purchased_delta + bonus_delta <> 0)
);

create index if not exists merchant_credit_ledger_user_created_idx
  on public.merchant_credit_ledger (user_id, created_at desc);

create table if not exists public.merchant_credit_packages (
  package_key text primary key,
  display_name text not null,
  price_kobo bigint not null check (price_kobo > 0),
  credits bigint not null check (credits > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  recommended boolean not null default false,
  best_value boolean not null default false,
  active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.merchant_credit_packages
  (package_key, display_name, price_kobo, credits, recommended, best_value, sort_order)
values
  ('starter', 'Starter', 100000, 50, false, false, 1),
  ('growth', 'Growth', 250000, 140, true, false, 2),
  ('business', 'Business', 500000, 300, false, true, 3),
  ('enterprise', 'Enterprise', 1000000, 650, false, false, 4)
on conflict (package_key) do nothing;

create table if not exists public.merchant_credit_action_costs (
  action text primary key,
  credits bigint not null check (credits > 0),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.merchant_credit_action_costs (action, credits)
values
  ('product_publication', 5),
  ('story_creation', 2),
  ('collection_creation', 10),
  ('boost_24h', 10)
on conflict (action) do nothing;

create table if not exists public.merchant_credit_purchases (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_key text not null,
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  credits bigint not null check (credits > 0),
  status text not null default 'pending'
    check (status in ('pending', 'successful', 'failed', 'abandoned', 'refunded')),
  email text not null default '',
  provider_data jsonb not null default '{}'::jsonb,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists merchant_credit_purchases_user_created_idx
  on public.merchant_credit_purchases (user_id, created_at desc);

create table if not exists public.merchant_credit_missions (
  mission_key text primary key,
  title text not null,
  description text not null,
  target_value numeric not null check (target_value > 0),
  reward_credits bigint not null check (reward_credits > 0),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.merchant_credit_missions
  (mission_key, title, description, target_value, reward_credits)
values
  ('profile_completion', 'Complete your profile', 'Complete all required profile fields.', 1, 10),
  ('five_approved_products', 'Publish five approved products', 'Have five approved products.', 5, 15),
  ('twenty_genuine_followers', 'Reach 20 genuine followers', 'Earn 20 genuine followers.', 20, 10),
  ('ten_genuine_saves', 'Earn 10 genuine saves', 'Receive 10 genuine product saves.', 10, 10),
  ('portfolio_quality', 'Build a quality portfolio', 'Meet the portfolio quality standard.', 1, 15),
  ('verification', 'Verify your account', 'Complete account verification.', 1, 20)
on conflict (mission_key) do nothing;

create table if not exists public.merchant_credit_mission_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_key text not null references public.merchant_credit_missions(mission_key),
  progress_value numeric not null default 0 check (progress_value >= 0),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, mission_key)
);

create table if not exists public.merchant_credit_mission_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_key text not null references public.merchant_credit_missions(mission_key),
  operation_id uuid not null unique references public.merchant_credit_operations(id),
  reward_credits bigint not null check (reward_credits > 0),
  claimed_at timestamptz not null default now(),
  unique (user_id, mission_key)
);

alter table public.posts
  add column if not exists credit_billing_status text not null default 'grandfathered';

alter table public.posts
  drop constraint if exists posts_credit_billing_status_check;
alter table public.posts
  add constraint posts_credit_billing_status_check
  check (credit_billing_status in ('grandfathered', 'unbilled', 'free', 'charged'));
alter table public.posts
  alter column credit_billing_status set default 'unbilled';

drop policy if exists "Sellers can create their own collections" on public.seller_collections;
revoke insert on table public.seller_collections from public, anon, authenticated;
revoke insert on table public.tailor_stories from public, anon, authenticated;

alter table public.merchant_credit_wallets enable row level security;
alter table public.merchant_credit_bonus_lots enable row level security;
alter table public.merchant_credit_operations enable row level security;
alter table public.merchant_credit_ledger enable row level security;
alter table public.merchant_credit_packages enable row level security;
alter table public.merchant_credit_action_costs enable row level security;
alter table public.merchant_credit_purchases enable row level security;
alter table public.merchant_credit_missions enable row level security;
alter table public.merchant_credit_mission_progress enable row level security;
alter table public.merchant_credit_mission_claims enable row level security;

revoke all on table
  public.merchant_credit_wallets,
  public.merchant_credit_bonus_lots,
  public.merchant_credit_operations,
  public.merchant_credit_ledger,
  public.merchant_credit_packages,
  public.merchant_credit_action_costs,
  public.merchant_credit_purchases,
  public.merchant_credit_missions,
  public.merchant_credit_mission_progress,
  public.merchant_credit_mission_claims
from public, anon, authenticated;

grant all on table
  public.merchant_credit_wallets,
  public.merchant_credit_bonus_lots,
  public.merchant_credit_operations,
  public.merchant_credit_ledger,
  public.merchant_credit_packages,
  public.merchant_credit_action_costs,
  public.merchant_credit_purchases,
  public.merchant_credit_missions,
  public.merchant_credit_mission_progress,
  public.merchant_credit_mission_claims
to service_role;

insert into public.merchant_credit_wallets (user_id)
select id from public.profiles
on conflict (user_id) do nothing;

create or replace function public.reject_merchant_credit_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Merchant credit ledger is append-only' using errcode = '55000';
end;
$$;

drop trigger if exists merchant_credit_ledger_append_only on public.merchant_credit_ledger;
create trigger merchant_credit_ledger_append_only
  before update or delete on public.merchant_credit_ledger
  for each row execute function public.reject_merchant_credit_ledger_mutation();

revoke all on function public.reject_merchant_credit_ledger_mutation()
  from public, anon, authenticated;

-- Internal debit primitive. Returns the existing operation without charging again for a
-- matching (user, idempotency key); resource creation callers set resource_id before commit.
create or replace function public.apply_merchant_credit_spend(
  p_user_id uuid,
  p_action text,
  p_idempotency_key text,
  p_credits bigint,
  p_resource_type text default null,
  p_resource_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet public.merchant_credit_wallets%rowtype;
  v_operation public.merchant_credit_operations%rowtype;
  v_operation_id uuid;
  v_available_bonus bigint := 0;
  v_bonus_to_spend bigint := 0;
  v_purchased_to_spend bigint := 0;
  v_remaining bigint;
  v_take bigint;
  v_allocations jsonb := '[]'::jsonb;
  v_lot record;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for merchant credit spend' using errcode = '42501';
  end if;
  if p_user_id is null or nullif(btrim(p_idempotency_key), '') is null
    or p_credits < 0 or nullif(btrim(p_action), '') is null then
    raise exception 'Invalid merchant credit spend arguments' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Merchant credit owner profile does not exist' using errcode = 'P0002';
  end if;

  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into v_wallet
  from public.merchant_credit_wallets
  where user_id = p_user_id
  for update;

  select * into v_operation
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_operation.action <> p_action
      or v_operation.direction <> 'spend'
      or v_operation.credits <> p_credits then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return jsonb_build_object(
      'operation_id', v_operation.id,
      'already_processed', true,
      'resource_id', v_operation.resource_id
    );
  end if;

  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits, resource_type, resource_id)
  values
    (p_user_id, p_idempotency_key, p_action, 'spend', p_credits, p_resource_type, p_resource_id)
  returning id into v_operation_id;

  if p_credits > 0 then
    select coalesce(sum(remaining_credits), 0)
    into v_available_bonus
    from public.merchant_credit_bonus_lots
    where user_id = p_user_id and expires_at > now() and remaining_credits > 0;

    v_bonus_to_spend := least(p_credits, v_available_bonus);
    v_purchased_to_spend := p_credits - v_bonus_to_spend;
    if v_wallet.purchased_credits < v_purchased_to_spend then
      raise exception 'Insufficient merchant credits' using errcode = 'P0001';
    end if;

    v_remaining := v_bonus_to_spend;
    for v_lot in
      select id, remaining_credits
      from public.merchant_credit_bonus_lots
      where user_id = p_user_id
        and expires_at > now()
        and remaining_credits > 0
      order by expires_at, created_at, id
      for update
    loop
      exit when v_remaining = 0;
      v_take := least(v_remaining, v_lot.remaining_credits);
      update public.merchant_credit_bonus_lots
      set remaining_credits = remaining_credits - v_take
      where id = v_lot.id;
      v_allocations := v_allocations || jsonb_build_array(
        jsonb_build_object('lot_id', v_lot.id, 'credits', v_take)
      );
      v_remaining := v_remaining - v_take;
    end loop;

    if v_remaining <> 0 then
      raise exception 'Bonus credit balance changed during spend' using errcode = '40001';
    end if;

    update public.merchant_credit_wallets
    set purchased_credits = purchased_credits - v_purchased_to_spend,
        updated_at = now()
    where user_id = p_user_id;

    insert into public.merchant_credit_ledger
      (operation_id, user_id, action, purchased_delta, bonus_delta, bonus_allocations)
    values
      (v_operation_id, p_user_id, p_action, -v_purchased_to_spend, -v_bonus_to_spend, v_allocations);
  end if;

  return jsonb_build_object(
    'operation_id', v_operation_id,
    'already_processed', false,
    'resource_id', p_resource_id
  );
end;
$$;

revoke all on function public.apply_merchant_credit_spend(uuid, text, text, bigint, text, uuid)
  from public, anon, authenticated;
grant execute on function public.apply_merchant_credit_spend(uuid, text, text, bigint, text, uuid)
  to service_role;

-- Creates either a draft at no charge or a published post, charging 5 credits only
-- after the user's first 10 active published listings. p_post accepts title, description,
-- tags, and pricing; the owner, status, and billing state are assigned by this RPC.
create or replace function public.create_merchant_product_post(
  p_user_id uuid,
  p_post jsonb,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_charge bigint := 0;
  v_cost bigint;
  v_active_count bigint;
  v_operation jsonb;
  v_operation_id uuid;
  v_existing_action text;
  v_existing_direction text;
  v_post_id uuid;
  v_billing_status text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for product post creation' using errcode = '42501';
  end if;
  if p_post is null or jsonb_typeof(p_post) <> 'object' then
    raise exception 'Post payload must be a JSON object' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Product post owner profile does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
  perform 1 from public.merchant_credit_wallets where user_id = p_user_id for update;

  select id, action, direction, resource_id
  into v_operation_id, v_existing_action, v_existing_direction, v_post_id
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing_action <> 'product_post_create'
      or v_existing_direction <> 'spend'
      or v_post_id is null then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return v_post_id;
  end if;

  v_status := coalesce(nullif(p_post->>'status', ''), 'published');
  if v_status not in ('draft', 'pending_review') then
    raise exception 'New posts may only be created as drafts or submitted listings' using errcode = '22023';
  end if;

  if v_status = 'pending_review' then
    select count(*) into v_active_count
    from public.posts
    where author_id = p_user_id
      and status = 'published'
      and deleted_at is null;
    if v_active_count >= 10 then
      select credits into v_cost
      from public.merchant_credit_action_costs
      where action = 'product_publication' and active;
      if not found then
        raise exception 'Product publication cost is not configured' using errcode = 'P0001';
      end if;
      v_charge := v_cost;
    end if;
  end if;

  v_billing_status := case
    when v_status = 'draft' then 'unbilled'
    when v_charge > 0 then 'charged'
    else 'free'
  end;
  v_operation := public.apply_merchant_credit_spend(
    p_user_id, 'product_post_create', p_idempotency_key, v_charge, 'post', null
  );
  v_operation_id := (v_operation->>'operation_id')::uuid;

  insert into public.posts
    (
      author_id, title, description, image_url, image_alt, tags, pricing,
      listing_type, category_id, currency, location, image_assets, status,
      stock_quantity, availability, moderation_status, moderation_note,
      listing_details, price_min, price_max, credit_billing_status,
      is_promoted, is_blocked, created_at, updated_at, published_at
    )
  values
    (
      p_user_id,
      coalesce(p_post->>'title', ''),
      coalesce(p_post->>'description', ''),
      coalesce(p_post->>'image_url', ''),
      coalesce(p_post->>'image_alt', ''),
      coalesce(array(select jsonb_array_elements_text(p_post->'tags')), array[]::text[]),
      coalesce(p_post->'pricing', '{}'::jsonb),
      coalesce(p_post->>'listing_type', 'CLOTHING'),
      nullif(p_post->>'category_id', ''),
      coalesce(p_post->>'currency', 'USD'),
      coalesce(p_post->'location', '{}'::jsonb),
      coalesce(p_post->'image_assets', '[]'::jsonb),
      v_status,
      nullif(p_post->>'stock_quantity', '')::numeric,
      coalesce(p_post->>'availability', 'available'),
      'pending',
      '',
      coalesce(p_post->'listing_details', '{}'::jsonb),
      nullif(p_post->>'price_min', '')::numeric,
      nullif(p_post->>'price_max', '')::numeric,
      v_billing_status,
      coalesce((p_post->>'is_promoted')::boolean, false),
      false,
      coalesce((p_post->>'created_at')::timestamptz, now()),
      coalesce((p_post->>'updated_at')::timestamptz, now()),
      null
    )
  returning id into v_post_id;

  update public.merchant_credit_operations
  set resource_id = v_post_id
  where id = v_operation_id;
  return v_post_id;
end;
$$;

revoke all on function public.create_merchant_product_post(uuid, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.create_merchant_product_post(uuid, jsonb, text)
  to service_role;

-- Publishes an owned draft and charges the configured publication cost unless the
-- seller still has fewer than 10 active published listings. Returns the post id.
create or replace function public.publish_merchant_product_post(
  p_user_id uuid,
  p_post_id uuid,
  p_post jsonb,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.posts%rowtype;
  v_operation_id uuid;
  v_action text;
  v_direction text;
  v_resource_id uuid;
  v_cost bigint := 0;
  v_active_count bigint;
  v_result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for draft publication' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Product post owner profile does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
  perform 1 from public.merchant_credit_wallets where user_id = p_user_id for update;

  select id, action, direction, resource_id
  into v_operation_id, v_action, v_direction, v_resource_id
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_action <> 'product_draft_publish' or v_direction <> 'spend'
      or v_resource_id is distinct from p_post_id then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return p_post_id;
  end if;

  select * into v_post
  from public.posts
  where id = p_post_id and author_id = p_user_id
  for update;
  if not found then
    raise exception 'Owned product post does not exist' using errcode = 'P0002';
  end if;
  if v_post.status <> 'draft' then
    raise exception 'Only a draft can be published through this RPC' using errcode = '22023';
  end if;

  select count(*) into v_active_count
  from public.posts
  where author_id = p_user_id
    and status = 'published'
    and deleted_at is null;
  if v_active_count >= 10 then
    select credits into v_cost
    from public.merchant_credit_action_costs
    where action = 'product_publication' and active;
    if not found then
      raise exception 'Product publication cost is not configured' using errcode = 'P0001';
    end if;
  end if;

  v_result := public.apply_merchant_credit_spend(
    p_user_id, 'product_draft_publish', p_idempotency_key, v_cost, 'post', p_post_id
  );
  v_operation_id := (v_result->>'operation_id')::uuid;

  update public.posts
  set title = coalesce(p_post->>'title', title),
      description = coalesce(p_post->>'description', description),
      image_url = coalesce(p_post->>'image_url', image_url),
      image_alt = coalesce(p_post->>'image_alt', image_alt),
      tags = coalesce(array(select jsonb_array_elements_text(p_post->'tags')), tags),
      pricing = coalesce(p_post->'pricing', pricing),
      listing_type = coalesce(p_post->>'listing_type', listing_type),
      category_id = coalesce(nullif(p_post->>'category_id', ''), category_id),
      currency = coalesce(p_post->>'currency', currency),
      location = coalesce(p_post->'location', location),
      image_assets = coalesce(p_post->'image_assets', image_assets),
      status = 'pending_review',
      moderation_status = 'pending',
      moderation_note = '',
      stock_quantity = case when p_post ? 'stock_quantity'
        then nullif(p_post->>'stock_quantity', '')::numeric else stock_quantity end,
      availability = coalesce(p_post->>'availability', availability),
      listing_details = coalesce(p_post->'listing_details', listing_details),
      price_min = case when p_post ? 'price_min'
        then nullif(p_post->>'price_min', '')::numeric else price_min end,
      price_max = case when p_post ? 'price_max'
        then nullif(p_post->>'price_max', '')::numeric else price_max end,
      credit_billing_status = case when v_cost > 0 then 'charged' else 'free' end,
      published_at = null,
      updated_at = coalesce((p_post->>'updated_at')::timestamptz, now())
  where id = p_post_id;

  update public.merchant_credit_operations
  set resource_id = p_post_id
  where id = v_operation_id;
  return p_post_id;
end;
$$;

revoke all on function public.publish_merchant_product_post(uuid, uuid, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.publish_merchant_product_post(uuid, uuid, jsonb, text)
  to service_role;

-- Creates a seller collection and debits its configured cost atomically; duplicate
-- calls with the same user/key return the original collection id.
create or replace function public.create_merchant_collection(
  p_user_id uuid,
  p_title text,
  p_description text default '',
  p_image_urls text[] default array[]::text[],
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cost bigint;
  v_result jsonb;
  v_operation_id uuid;
  v_existing_action text;
  v_existing_resource uuid;
  v_collection_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for collection creation' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Collection owner profile does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id) on conflict (user_id) do nothing;
  perform 1 from public.merchant_credit_wallets where user_id = p_user_id for update;

  select action, resource_id into v_existing_action, v_existing_resource
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing_action <> 'collection_creation' or v_existing_resource is null then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return v_existing_resource;
  end if;

  select credits into v_cost from public.merchant_credit_action_costs
  where action = 'collection_creation' and active;
  if not found then
    raise exception 'Collection creation cost is not configured' using errcode = 'P0001';
  end if;
  v_result := public.apply_merchant_credit_spend(
    p_user_id, 'collection_creation', p_idempotency_key, v_cost, 'collection', null
  );
  v_operation_id := (v_result->>'operation_id')::uuid;

  insert into public.seller_collections (seller_id, title, description, image_urls)
  values (p_user_id, p_title, coalesce(p_description, ''), coalesce(p_image_urls, array[]::text[]))
  returning id into v_collection_id;
  update public.merchant_credit_operations
  set resource_id = v_collection_id
  where id = v_operation_id;
  return v_collection_id;
end;
$$;

revoke all on function public.create_merchant_collection(uuid, text, text, text[], text)
  from public, anon, authenticated;
grant execute on function public.create_merchant_collection(uuid, text, text, text[], text)
  to service_role;

-- Creates a 24-hour story and atomically spends the configured story-creation cost.
create or replace function public.create_merchant_story(
  p_user_id uuid,
  p_media_url text,
  p_thumbnail_url text,
  p_media_type text,
  p_cloudinary_public_id text,
  p_caption text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cost bigint;
  v_result jsonb;
  v_operation_id uuid;
  v_existing_action text;
  v_existing_resource uuid;
  v_story_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for story creation' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Story owner profile does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id) on conflict (user_id) do nothing;
  perform 1 from public.merchant_credit_wallets where user_id = p_user_id for update;

  select action, resource_id into v_existing_action, v_existing_resource
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing_action <> 'story_creation' or v_existing_resource is null then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return v_existing_resource;
  end if;

  select credits into v_cost from public.merchant_credit_action_costs
  where action = 'story_creation' and active;
  if not found then
    raise exception 'Story creation cost is not configured' using errcode = 'P0001';
  end if;
  v_result := public.apply_merchant_credit_spend(
    p_user_id, 'story_creation', p_idempotency_key, v_cost, 'story', null
  );
  v_operation_id := (v_result->>'operation_id')::uuid;

  insert into public.tailor_stories
    (tailor_id, media_url, thumbnail_url, media_type, cloudinary_public_id, caption, expires_at)
  values
    (p_user_id, p_media_url, coalesce(p_thumbnail_url, ''), p_media_type,
     p_cloudinary_public_id, coalesce(p_caption, ''), now() + interval '24 hours')
  returning id into v_story_id;
  update public.merchant_credit_operations
  set resource_id = v_story_id
  where id = v_operation_id;
  return v_story_id;
end;
$$;

revoke all on function public.create_merchant_story(uuid, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_merchant_story(uuid, text, text, text, text, text, text)
  to service_role;

-- Generic idempotent spend contract intended for boosts. p_action must be an active
-- boost_* action configured in merchant_credit_action_costs.
create or replace function public.spend_merchant_credits(
  p_user_id uuid,
  p_action text,
  p_idempotency_key text,
  p_resource_type text default null,
  p_resource_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cost bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for merchant credit spend' using errcode = '42501';
  end if;
  if p_action not like 'boost\_%' escape '\' then
    raise exception 'Generic credit spend is reserved for boost actions' using errcode = '22023';
  end if;
  select credits into v_cost
  from public.merchant_credit_action_costs
  where action = p_action and active;
  if not found then
    raise exception 'Boost action cost is not configured' using errcode = '22023';
  end if;
  return public.apply_merchant_credit_spend(
    p_user_id, p_action, p_idempotency_key, v_cost, p_resource_type, p_resource_id
  );
end;
$$;

revoke all on function public.spend_merchant_credits(uuid, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.spend_merchant_credits(uuid, text, text, text, uuid)
  to service_role;

-- Atomically spends for a 24-hour listing boost and applies the boost in the same
-- transaction. Repeated requests with the same key return without extending it again.
create or replace function public.boost_merchant_listing(
  p_user_id uuid,
  p_post_id uuid,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.posts%rowtype;
  v_result jsonb;
  v_operation_id uuid;
  v_existing_action text;
  v_existing_resource uuid;
  v_cost bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for listing boosts' using errcode = '42501';
  end if;

  select id, action, resource_id
  into v_operation_id, v_existing_action, v_existing_resource
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing_action <> 'boost_24h' or v_existing_resource is distinct from p_post_id then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return p_post_id;
  end if;

  select * into v_post
  from public.posts
  where id = p_post_id and author_id = p_user_id and deleted_at is null
  for update;
  if not found then
    raise exception 'Owned listing does not exist' using errcode = 'P0002';
  end if;
  if v_post.status <> 'published' or v_post.moderation_status <> 'approved' then
    raise exception 'Only approved published listings can be boosted' using errcode = '22023';
  end if;

  select credits into v_cost
  from public.merchant_credit_action_costs
  where action = 'boost_24h' and active;
  if not found then
    raise exception 'Listing boost cost is not configured' using errcode = 'P0001';
  end if;
  v_result := public.apply_merchant_credit_spend(
    p_user_id, 'boost_24h', p_idempotency_key, v_cost, 'post', p_post_id
  );
  v_operation_id := (v_result->>'operation_id')::uuid;

  update public.posts
  set is_featured = true,
      featured_at = now(),
      featured_until = now() + interval '24 hours',
      featured_by = p_user_id,
      updated_at = now()
  where id = p_post_id;

  update public.merchant_credit_operations
  set resource_id = p_post_id
  where id = v_operation_id;
  return p_post_id;
end;
$$;

revoke all on function public.boost_merchant_listing(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.boost_merchant_listing(uuid, uuid, text)
  to service_role;

-- Fulfills a stored Paystack purchase exactly once. Provider verification must include
-- matching reference, kobo amount, NGN currency, and status=success; credits come only
-- from the persisted purchase row, never from the caller.
create or replace function public.fulfill_merchant_credit_purchase(
  p_reference text,
  p_provider_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.merchant_credit_purchases%rowtype;
  v_wallet public.merchant_credit_wallets%rowtype;
  v_operation_id uuid;
  v_idempotency_key text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for purchase fulfillment' using errcode = '42501';
  end if;
  if nullif(btrim(p_reference), '') is null or jsonb_typeof(p_provider_data) <> 'object' then
    raise exception 'Valid payment reference and provider response are required' using errcode = '22023';
  end if;

  select * into v_purchase
  from public.merchant_credit_purchases
  where reference = p_reference
  for update;
  if not found then
    raise exception 'Merchant credit purchase does not exist' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles where id = v_purchase.user_id for update;
  if not found then
    raise exception 'Merchant credit purchase owner does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (v_purchase.user_id) on conflict (user_id) do nothing;
  select * into v_wallet
  from public.merchant_credit_wallets
  where user_id = v_purchase.user_id
  for update;

  if coalesce(p_provider_data->>'reference', '') <> v_purchase.reference
    or coalesce(p_provider_data->>'amount', '') !~ '^[0-9]+$'
    or (p_provider_data->>'amount')::bigint <> v_purchase.amount_kobo
    or upper(coalesce(p_provider_data->>'currency', '')) <> v_purchase.currency
    or lower(coalesce(p_provider_data->>'status', '')) <> 'success' then
    raise exception 'Paystack payment details do not match the stored purchase' using errcode = '22023';
  end if;

  if v_purchase.status = 'successful' then
    return jsonb_build_object(
      'reference', v_purchase.reference,
      'credits_granted', v_purchase.credits,
      'purchased_balance', v_wallet.purchased_credits,
      'already_fulfilled', true
    );
  end if;
  if v_purchase.status <> 'pending' then
    raise exception 'Merchant credit purchase is not fulfillable' using errcode = '22023';
  end if;

  v_idempotency_key := 'paystack:' || v_purchase.reference;
  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits)
  values
    (v_purchase.user_id, v_idempotency_key, 'credit_purchase', 'purchased_grant', v_purchase.credits)
  returning id into v_operation_id;

  update public.merchant_credit_wallets
  set purchased_credits = purchased_credits + v_purchase.credits,
      updated_at = now()
  where user_id = v_purchase.user_id
  returning * into v_wallet;

  insert into public.merchant_credit_ledger
    (operation_id, user_id, action, purchased_delta, audit_data)
  values
    (v_operation_id, v_purchase.user_id, 'credit_purchase', v_purchase.credits,
     jsonb_build_object('reference', v_purchase.reference, 'package_key', v_purchase.package_key));

  update public.merchant_credit_purchases
  set status = 'successful',
      provider_data = p_provider_data,
      fulfilled_at = now(),
      updated_at = now()
  where id = v_purchase.id;

  return jsonb_build_object(
    'reference', v_purchase.reference,
    'credits_granted', v_purchase.credits,
    'purchased_balance', v_wallet.purchased_credits,
    'already_fulfilled', false
  );
end;
$$;

revoke all on function public.fulfill_merchant_credit_purchase(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.fulfill_merchant_credit_purchase(text, jsonb)
  to service_role;

-- Service-side progress is monotonic. Inputs should be based on verified marketplace
-- activity; completion and rewards are still enforced by the claim RPC.
create or replace function public.record_merchant_mission_progress(
  p_user_id uuid,
  p_mission_key text,
  p_progress_value numeric
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target numeric;
  v_progress numeric;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for mission progress' using errcode = '42501';
  end if;
  if p_progress_value < 0 then
    raise exception 'Mission progress cannot be negative' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Mission owner profile does not exist' using errcode = 'P0002';
  end if;
  select target_value into v_target
  from public.merchant_credit_missions
  where mission_key = p_mission_key and active
  for share;
  if not found then
    raise exception 'Mission does not exist or is inactive' using errcode = 'P0002';
  end if;

  insert into public.merchant_credit_mission_progress
    (user_id, mission_key, progress_value, completed_at, updated_at)
  values
    (p_user_id, p_mission_key, p_progress_value,
     case when p_progress_value >= v_target then now() else null end, now())
  on conflict (user_id, mission_key) do update
  set progress_value = greatest(public.merchant_credit_mission_progress.progress_value, excluded.progress_value),
      completed_at = coalesce(
        public.merchant_credit_mission_progress.completed_at,
        case when greatest(public.merchant_credit_mission_progress.progress_value, excluded.progress_value) >= v_target
          then now() else null end
      ),
      updated_at = now()
  returning progress_value into v_progress;
  return v_progress;
end;
$$;

revoke all on function public.record_merchant_mission_progress(uuid, text, numeric)
  from public, anon, authenticated;
grant execute on function public.record_merchant_mission_progress(uuid, text, numeric)
  to service_role;

-- Claims a completed mission at most once and grants its configured reward as a
-- 30-day bonus-credit lot, with the claim and append-only ledger in the same transaction.
create or replace function public.claim_merchant_mission_reward(
  p_user_id uuid,
  p_mission_key text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mission public.merchant_credit_missions%rowtype;
  v_progress public.merchant_credit_mission_progress%rowtype;
  v_claim public.merchant_credit_mission_claims%rowtype;
  v_operation_id uuid;
  v_existing_action text;
  v_existing_direction text;
  v_existing_credits bigint;
  v_existing_resource uuid;
  v_wallet public.merchant_credit_wallets%rowtype;
  v_lot_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for mission reward claim' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Mission owner profile does not exist' using errcode = 'P0002';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id) on conflict (user_id) do nothing;
  select * into v_wallet
  from public.merchant_credit_wallets
  where user_id = p_user_id
  for update;

  select * into v_claim
  from public.merchant_credit_mission_claims
  where user_id = p_user_id and mission_key = p_mission_key
  for update;
  if found then
    return jsonb_build_object(
      'mission_key', p_mission_key,
      'credits_awarded', v_claim.reward_credits,
      'already_claimed', true
    );
  end if;

  select * into v_mission
  from public.merchant_credit_missions
  where mission_key = p_mission_key and active
  for share;
  if not found then
    raise exception 'Mission does not exist or is inactive' using errcode = 'P0002';
  end if;
  select * into v_progress
  from public.merchant_credit_mission_progress
  where user_id = p_user_id and mission_key = p_mission_key
  for update;
  if not found or v_progress.progress_value < v_mission.target_value then
    raise exception 'Mission is not complete' using errcode = 'P0001';
  end if;

  select id, action, direction, credits, resource_id
  into v_operation_id, v_existing_action, v_existing_direction, v_existing_credits, v_existing_resource
  from public.merchant_credit_operations
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;
  if found then
    raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
  end if;

  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits)
  values
    (p_user_id, p_idempotency_key, 'mission_reward:' || p_mission_key, 'bonus_grant', v_mission.reward_credits)
  returning id into v_operation_id;
  insert into public.merchant_credit_bonus_lots
    (user_id, granted_credits, remaining_credits, expires_at, source, source_id)
  values
    (p_user_id, v_mission.reward_credits, v_mission.reward_credits,
     now() + interval '30 days', 'mission_reward', p_mission_key)
  returning id into v_lot_id;
  insert into public.merchant_credit_ledger
    (operation_id, user_id, action, bonus_delta, bonus_allocations, audit_data)
  values
    (v_operation_id, p_user_id, 'mission_reward:' || p_mission_key, v_mission.reward_credits,
     jsonb_build_array(jsonb_build_object('lot_id', v_lot_id, 'credits', v_mission.reward_credits)),
     jsonb_build_object('mission_key', p_mission_key));

  insert into public.merchant_credit_mission_claims
    (user_id, mission_key, operation_id, reward_credits)
  values
    (p_user_id, p_mission_key, v_operation_id, v_mission.reward_credits)
  returning * into v_claim;

  return jsonb_build_object(
    'mission_key', p_mission_key,
    'credits_awarded', v_claim.reward_credits,
    'already_claimed', false,
    'expires_at', now() + interval '30 days'
  );
end;
$$;

revoke all on function public.claim_merchant_mission_reward(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.claim_merchant_mission_reward(uuid, text, text)
  to service_role;

-- Super Admin-only bonus grant. The API can call this through the service role, but
-- the caller must provide a reason and the actor id for a durable audit trail.
create or replace function public.grant_merchant_bonus_credits(
  p_user_id uuid,
  p_credits bigint,
  p_expires_at timestamptz,
  p_reason text,
  p_admin_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_operation_id uuid;
  v_lot_id uuid;
  v_existing_action text;
  v_existing_direction text;
  v_existing_credits bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for bonus credit grants' using errcode = '42501';
  end if;
  if p_user_id is null or p_credits <= 0 or p_expires_at <= now()
    or nullif(btrim(p_reason), '') is null or p_admin_id is null
    or nullif(btrim(p_idempotency_key), '') is null then
    raise exception 'Invalid bonus credit grant arguments' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Bonus credit owner profile does not exist' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles where id = p_admin_id and is_super_admin;
  if not found then
    raise exception 'Bonus grant actor must be a Super Admin' using errcode = '42501';
  end if;
  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id) on conflict (user_id) do nothing;

  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits)
  values
    (p_user_id, p_idempotency_key, 'admin_bonus_grant', 'bonus_grant', p_credits)
  on conflict (user_id, idempotency_key) do nothing
  returning id into v_operation_id;
  if v_operation_id is null then
    select id, action, direction, credits
    into v_operation_id, v_existing_action, v_existing_direction, v_existing_credits
    from public.merchant_credit_operations
    where user_id = p_user_id and idempotency_key = p_idempotency_key;
    if v_existing_action <> 'admin_bonus_grant'
      or v_existing_direction <> 'bonus_grant'
      or v_existing_credits <> p_credits then
      raise exception 'Idempotency key was already used for a different operation' using errcode = '22023';
    end if;
    return jsonb_build_object('operation_id', v_operation_id, 'already_processed', true);
  end if;

  insert into public.merchant_credit_bonus_lots
    (user_id, granted_credits, remaining_credits, expires_at, source, source_id)
  values
    (p_user_id, p_credits, p_credits, p_expires_at, 'admin_bonus_grant', p_admin_id::text)
  returning id into v_lot_id;
  insert into public.merchant_credit_ledger
    (operation_id, user_id, action, bonus_delta, bonus_allocations, audit_data)
  values
    (v_operation_id, p_user_id, 'admin_bonus_grant', p_credits,
     jsonb_build_array(jsonb_build_object('lot_id', v_lot_id, 'credits', p_credits)),
     jsonb_build_object('reason', left(btrim(p_reason), 500), 'admin_id', p_admin_id));

  return jsonb_build_object(
    'operation_id', v_operation_id,
    'lot_id', v_lot_id,
    'credits_awarded', p_credits,
    'already_processed', false
  );
end;
$$;

revoke all on function public.grant_merchant_bonus_credits(uuid, bigint, timestamptz, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.grant_merchant_bonus_credits(uuid, bigint, timestamptz, text, uuid, text)
  to service_role;

-- Convert remaining legacy slot entitlements exactly once. The existing payment tables
-- are intentionally untouched. The profile counters are zeroed only after their unique
-- purchased-credit ledger grant is present.
do $$
declare
  v_profile record;
  v_slots bigint;
  v_operation_id uuid;
  v_key text;
begin
  for v_profile in
    select id, post_slots_purchased, collection_slots_purchased
    from public.profiles
    where coalesce(post_slots_purchased, 0) > 0
       or coalesce(collection_slots_purchased, 0) > 0
    order by id
    for update
  loop
    insert into public.merchant_credit_wallets (user_id)
    values (v_profile.id) on conflict (user_id) do nothing;

    if coalesce(v_profile.post_slots_purchased, 0) > 0 then
      v_slots := v_profile.post_slots_purchased::bigint * 5;
      v_key := 'legacy-post-slots:' || v_profile.id::text;
      v_operation_id := null;
      insert into public.merchant_credit_operations
        (user_id, idempotency_key, action, direction, credits)
      values (v_profile.id, v_key, 'legacy_post_slots', 'purchased_grant', v_slots)
      on conflict (user_id, idempotency_key) do nothing
      returning id into v_operation_id;

      if v_operation_id is not null then
        update public.merchant_credit_wallets
        set purchased_credits = purchased_credits + v_slots, updated_at = now()
        where user_id = v_profile.id;
        insert into public.merchant_credit_ledger
          (operation_id, user_id, action, purchased_delta, audit_data)
        values (v_operation_id, v_profile.id, 'legacy_post_slots', v_slots,
                jsonb_build_object('legacy_entitlement', 'post_slots_purchased',
                                   'slots', v_profile.post_slots_purchased));
      end if;

      if exists (
        select 1
        from public.merchant_credit_operations o
        join public.merchant_credit_ledger l on l.operation_id = o.id
        where o.user_id = v_profile.id and o.idempotency_key = v_key
          and o.credits = v_slots and o.direction = 'purchased_grant'
      ) then
        update public.profiles set post_slots_purchased = 0 where id = v_profile.id;
      end if;
    end if;

    if coalesce(v_profile.collection_slots_purchased, 0) > 0 then
      v_slots := v_profile.collection_slots_purchased::bigint * 10;
      v_key := 'legacy-collection-slots:' || v_profile.id::text;
      v_operation_id := null;
      insert into public.merchant_credit_operations
        (user_id, idempotency_key, action, direction, credits)
      values (v_profile.id, v_key, 'legacy_collection_slots', 'purchased_grant', v_slots)
      on conflict (user_id, idempotency_key) do nothing
      returning id into v_operation_id;

      if v_operation_id is not null then
        update public.merchant_credit_wallets
        set purchased_credits = purchased_credits + v_slots, updated_at = now()
        where user_id = v_profile.id;
        insert into public.merchant_credit_ledger
          (operation_id, user_id, action, purchased_delta, audit_data)
        values (v_operation_id, v_profile.id, 'legacy_collection_slots', v_slots,
                jsonb_build_object('legacy_entitlement', 'collection_slots_purchased',
                                   'slots', v_profile.collection_slots_purchased));
      end if;

      if exists (
        select 1
        from public.merchant_credit_operations o
        join public.merchant_credit_ledger l on l.operation_id = o.id
        where o.user_id = v_profile.id and o.idempotency_key = v_key
          and o.credits = v_slots and o.direction = 'purchased_grant'
      ) then
        update public.profiles set collection_slots_purchased = 0 where id = v_profile.id;
      end if;
    end if;
  end loop;
end;
$$;

-- The former quota trigger enforced legacy slot counts, which are now represented by
-- credits. Removing only that trigger leaves posts and payment history intact.
drop trigger if exists enforce_post_slot_quota on public.posts;

commit;
