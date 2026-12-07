-- Atelier Supabase schema
-- Run this through the Supabase SQL editor after configuring the project.

create extension if not exists "pgcrypto";

create table if not exists public.tailor_stories (
  id uuid primary key default gen_random_uuid(),
  tailor_id uuid not null references public.profiles(id) on delete cascade,
  media_url text not null,
  thumbnail_url text not null default '',
  media_type text not null check (media_type in ('image', 'video')),
  cloudinary_public_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  caption text not null default '',
  view_count integer not null default 0,
  like_count integer not null default 0
);

create table if not exists public.tailor_story_likes (
  story_id uuid not null references public.tailor_stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create table if not exists public.tailor_story_views (
  story_id uuid not null references public.tailor_stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create index if not exists tailor_stories_active_idx
  on public.tailor_stories (expires_at desc, created_at desc, tailor_id);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  role text not null default 'buyer' check (role in ('buyer', 'tailor', 'fabric_seller', 'admin')),
  phone text not null default '',
  country_code text not null default '',
  location jsonb not null default '{}'::jsonb,
  whatsapp_number text not null default '',
  shop_name text not null default '',
  bio text not null default '',
  handle text not null default '',
  avatar_url text,
  is_promoted boolean not null default false,
  promotion_targeting jsonb not null default '{}'::jsonb,
  promotion_expires_at timestamptz,
  collection_slots_purchased integer not null default 0 check (collection_slots_purchased >= 0 and collection_slots_purchased <= 28),
  is_blocked boolean not null default false,
  is_warned boolean not null default false,
  warning_note text not null default '',
  followers uuid[] not null default array[]::uuid[],
  is_super_admin boolean not null default false,
  added_by_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.premium_payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text not null check (plan_id in ('starter', 'professional', 'premium')),
  amount bigint not null check (amount > 0),
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending', 'successful', 'failed', 'abandoned', 'refunded')),
  email text not null default '',
  provider_data jsonb not null default '{}'::jsonb,
  activated_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  image_url text not null,
  image_alt text not null default '',
  tags text[] not null default array[]::text[],
  pricing jsonb not null default '{}'::jsonb,
  listing_type text not null default 'CLOTHING' check (listing_type in ('CLOTHING', 'FABRIC', 'TAILOR_PORTFOLIO')),
  category_id text,
  currency text not null default 'USD',
  location jsonb not null default '{}'::jsonb,
  image_assets jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'rejected', 'paused', 'sold_out', 'archived')),
  published_at timestamptz,
  stock_quantity numeric(18, 3) check (stock_quantity is null or stock_quantity >= 0),
  availability text not null default 'available' check (availability in ('available', 'made_to_order', 'limited', 'unavailable')),
  moderation_status text not null default 'pending' check (moderation_status in ('pending', 'approved', 'rejected')),
  moderation_note text not null default '',
  listing_details jsonb not null default '{}'::jsonb,
  price_min numeric(18, 2) check (price_min is null or price_min >= 0),
  price_max numeric(18, 2) check (price_max is null or price_max >= 0),
  deleted_at timestamptz,
  search_document tsvector,
  is_promoted boolean not null default false,
  is_blocked boolean not null default false,
  like_count integer not null default 0,
  save_count integer not null default 0,
  rating_count integer not null default 0,
  rating_sum numeric(18, 3) not null default 0,
  rating_average numeric(4, 2) not null default 0,
  popularity_score numeric(18, 3) not null default 0,
  is_featured boolean not null default false,
  featured_at timestamptz,
  featured_until timestamptz,
  featured_by uuid references public.profiles(id) on delete set null,
  check (price_max is null or price_min is null or price_max >= price_min),
  check (not is_featured or (featured_at is not null and featured_until is not null)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.refresh_post_search_document()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.search_document :=
    setweight(to_tsvector('simple'::regconfig, coalesce(new.title, '')), 'A')
    || setweight(to_tsvector('simple'::regconfig, coalesce(new.description, '')), 'B')
    || setweight(to_tsvector('simple'::regconfig, coalesce(array_to_string(new.tags, ' '), '')), 'C')
    || to_tsvector(
      'simple'::regconfig,
      coalesce(new.category_id, '') || ' ' || coalesce(new.listing_type, '')
        || ' ' || coalesce(new.listing_details::text, '')
    );
  return new;
end;
$$;

drop trigger if exists posts_search_document_refresh on public.posts;
create trigger posts_search_document_refresh
before insert or update of title, description, tags, category_id, listing_type, listing_details
on public.posts
for each row execute function public.refresh_post_search_document();

update public.posts
set search_document =
  setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A')
  || setweight(to_tsvector('simple'::regconfig, coalesce(description, '')), 'B')
  || setweight(to_tsvector('simple'::regconfig, coalesce(array_to_string(tags, ' '), '')), 'C')
  || to_tsvector(
    'simple'::regconfig,
    coalesce(category_id, '') || ' ' || coalesce(listing_type, '')
      || ' ' || coalesce(listing_details::text, '')
  );

create table if not exists public.listing_changes (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.posts(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (listing_id, reporter_id)
);

create table if not exists public.seller_collections (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  image_urls text[] not null default array[]::text[],
  created_at timestamptz not null default now()
);

create table if not exists public.marketplace_style_references (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  storage_path text not null unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists marketplace_style_references_created_idx
  on public.marketplace_style_references (created_at desc, id desc);

create table if not exists public.collection_slot_payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null default 50000 check (amount = 50000),
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending', 'successful', 'failed', 'refunded')),
  email text not null default '',
  provider_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_saves (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.ratings (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create or replace function public.refresh_post_reaction_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_post_id uuid;
  delta integer;
begin
  target_post_id := case when tg_op = 'DELETE' then old.post_id else new.post_id end;
  delta := case when tg_op = 'DELETE' then -1 else 1 end;

  if tg_table_name = 'post_likes' then
    update public.posts
    set like_count = greatest(0, like_count + delta),
        popularity_score = greatest(0, popularity_score + delta)
    where id = target_post_id;
  else
    update public.posts
    set save_count = greatest(0, save_count + delta),
        popularity_score = greatest(0, popularity_score + (delta * 1.5))
    where id = target_post_id;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.refresh_post_rating_summary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts
    set rating_sum = rating_sum + new.rating,
        rating_average = round((rating_sum + new.rating) / (rating_count + 1), 2),
        rating_count = rating_count + 1
    where id = new.post_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.posts
    set rating_sum = greatest(0, rating_sum - old.rating),
        rating_average = case
          when rating_count > 1 then round((rating_sum - old.rating) / (rating_count - 1), 2)
          else 0
        end,
        rating_count = greatest(0, rating_count - 1)
    where id = old.post_id;
    return old;
  end if;

  update public.posts
  set rating_sum = rating_sum + new.rating - old.rating,
      rating_average = round((rating_sum + new.rating - old.rating) / nullif(rating_count, 0), 2)
  where id = new.post_id and rating_count > 0;
  return new;
end;
$$;

drop trigger if exists post_likes_feed_counts on public.post_likes;
create trigger post_likes_feed_counts
after insert or delete on public.post_likes
for each row execute function public.refresh_post_reaction_counts();

drop trigger if exists post_saves_feed_counts on public.post_saves;
create trigger post_saves_feed_counts
after insert or delete on public.post_saves
for each row execute function public.refresh_post_reaction_counts();

drop trigger if exists ratings_feed_summary on public.ratings;
create trigger ratings_feed_summary
after insert or update of rating or delete on public.ratings
for each row execute function public.refresh_post_rating_summary();

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_name text not null default '',
  sender_role text not null default 'buyer',
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_name text not null default '',
  post_id text not null default '',
  post_title text not null default '',
  content text not null,
  timestamp timestamptz not null default now(),
  is_read boolean not null default false,
  read_at timestamptz,
  type text not null default 'chat' check (type in ('chat', 'general'))
);

create table if not exists public.fabric_requests (
  id uuid primary key default gen_random_uuid(),
  post_id text not null,
  post_title text not null,
  post_image_url text not null default '',
  seller_id uuid not null references public.profiles(id) on delete cascade,
  seller_name text not null default '',
  seller_role text not null default 'tailor',
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  buyer_name text not null default '',
  buyer_email text not null default '',
  quantity numeric(18, 6) not null,
  quantity_unit text not null default 'pieces',
  preferred_color text not null default '',
  budget numeric(18, 2),
  currency text not null default 'USD',
  delivery_location text not null default '',
  needed_by text not null default '',
  notes text not null default '',
  status text not null default 'new' check (status in ('new', 'reviewed', 'quoted', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  type text not null default 'system' check (type in ('follow', 'like', 'message', 'system')),
  created_at timestamptz not null default now(),
  is_read boolean not null default false,
  action_url text
);

create table if not exists public.discovery_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  item_id text not null,
  event_type text not null check (event_type in ('VIEW', 'LIKE', 'SAVE', 'SHARE', 'ENQUIRY', 'RATING')),
  timestamp timestamptz not null default now(),
  session_id text not null
);

create table if not exists public.push_tokens (
  token_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.web_push_subscriptions (
  endpoint_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (role = 'admin' or is_super_admin = true)
  );
$$;

create or replace function public.is_profile_owner(user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() = user_id;
$$;

create or replace function public.is_seller_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.is_admin() or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('tailor', 'fabric_seller')
    )
  );
$$;

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.listing_changes enable row level security;
alter table public.listing_reports enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_saves enable row level security;
alter table public.ratings enable row level security;
alter table public.messages enable row level security;
alter table public.fabric_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.discovery_events enable row level security;
alter table public.push_tokens enable row level security;
alter table public.web_push_subscriptions enable row level security;
alter table public.settings enable row level security;
alter table public.seller_collections enable row level security;
alter table public.marketplace_style_references enable row level security;
alter table public.premium_payments enable row level security;
alter table public.collection_slot_payments enable row level security;

revoke all on table public.premium_payments, public.collection_slot_payments
  from public, anon, authenticated;
grant all on table public.premium_payments, public.collection_slot_payments
  to service_role;

create or replace function public.activate_collection_slot_payment(
  p_reference text,
  p_provider_data jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.collection_slot_payments%rowtype;
  v_slots integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required for collection slot fulfillment' using errcode = '42501';
  end if;

  if nullif(btrim(p_reference), '') is null then
    raise exception 'A payment reference is required' using errcode = '22023';
  end if;

  select *
  into v_payment
  from public.collection_slot_payments
  where reference = p_reference
  for update;

  if not found then
    raise exception 'Collection slot payment does not exist' using errcode = 'P0002';
  end if;

  select collection_slots_purchased
  into v_slots
  from public.profiles
  where id = v_payment.user_id
  for update;

  if not found then
    raise exception 'Collection slot owner profile does not exist' using errcode = 'P0002';
  end if;

  if v_payment.status in ('successful', 'refunded') then
    return v_slots;
  end if;

  update public.profiles
  set collection_slots_purchased = least(28, v_slots + 1),
      updated_at = now()
  where id = v_payment.user_id
  returning collection_slots_purchased into v_slots;

  update public.collection_slot_payments
  set status = 'successful',
      provider_data = coalesce(p_provider_data, '{}'::jsonb),
      updated_at = now()
  where id = v_payment.id;

  return v_slots;
end;
$$;

revoke all on function public.activate_collection_slot_payment(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.activate_collection_slot_payment(text, jsonb)
  to service_role;

create or replace function public.handles_profile_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.id := coalesce(new.id, auth.uid());
  new.email := coalesce(new.email, auth.email());
  new.created_at := coalesce(new.created_at, now());
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_insert on public.profiles;
create trigger profiles_insert before insert on public.profiles
for each row execute function public.handles_profile_insert();

create policy "Profiles are readable by owner or admin"
  on public.profiles for select using (public.is_profile_owner(id) or public.is_admin());

create policy "Profiles are insertable by their owner"
  on public.profiles for insert with check (
    public.is_admin()
    or (public.is_profile_owner(id) and role <> 'admin' and not is_super_admin)
  );

create policy "Profiles can be updated by owner or admin"
  on public.profiles for update using (public.is_profile_owner(id) or public.is_admin())
  with check (
    public.is_admin()
    or (public.is_profile_owner(id) and role <> 'admin' and not is_super_admin)
  );

create policy "Profiles are deletable only by admin"
  on public.profiles for delete using (public.is_admin());

create policy "Seller collections are publicly readable"
  on public.seller_collections for select using (true);

drop policy if exists "Marketplace style references are publicly readable" on public.marketplace_style_references;
create policy "Marketplace style references are publicly readable"
  on public.marketplace_style_references for select using (true);

create policy "Sellers can create their own collections"
  on public.seller_collections for insert
  with check (seller_id = auth.uid() and exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('tailor', 'fabric_seller') and not is_blocked
  ));

create policy "Sellers can update their own collections"
  on public.seller_collections for update
  using (seller_id = auth.uid() or public.is_admin())
  with check (seller_id = auth.uid() or public.is_admin());

create policy "Sellers can delete their own collections"
  on public.seller_collections for delete
  using (seller_id = auth.uid() or public.is_admin());

create policy "Published listings are publicly readable"
  on public.posts for select using (
    status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and not is_blocked and not exists (
    select 1 from public.profiles p where p.id = posts.author_id and p.is_blocked
  ));

create policy "Listings are mutated through the authorized API"
  on public.posts for all using (false) with check (false);

create policy "Likes are owned by the authenticated user"
  on public.post_likes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Saves are owned by the authenticated user"
  on public.post_saves for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Ratings are owned by the authenticated user"
  on public.ratings for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Messages are readable by sender, recipient, or admin"
  on public.messages for select using (sender_id = auth.uid() or recipient_id = auth.uid() or public.is_admin());

create policy "Messages are insertable by the sender"
  on public.messages for insert with check (sender_id = auth.uid() and recipient_id <> auth.uid());

create policy "Messages can be updated by recipient or admin"
  on public.messages for update using (recipient_id = auth.uid() or public.is_admin())
  with check (recipient_id = auth.uid() or public.is_admin());

create policy "Messages can be deleted by sender or admin"
  on public.messages for delete using (sender_id = auth.uid() or public.is_admin());

create policy "Fabric requests are visible to owner or admin"
  on public.fabric_requests for select using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

create policy "Fabric requests are insertable by buyer"
  on public.fabric_requests for insert with check (buyer_id = auth.uid());

create policy "Fabric requests can be updated by buyer, seller, or admin"
  on public.fabric_requests for update using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin())
  with check (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

create policy "Notifications are readable by owner or admin"
  on public.notifications for select using (user_id = auth.uid() or public.is_admin());

create policy "Notifications are insertable by admin"
  on public.notifications for insert with check (public.is_admin());

create policy "Notifications can be updated by owner or admin"
  on public.notifications for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy "Personal discovery events exclude commerce claims"
  on public.discovery_events for insert with check (
    user_id = auth.uid()
    and event_type in ('VIEW', 'LIKE', 'SAVE', 'SHARE', 'ENQUIRY', 'RATING')
  );

create policy "Discovery events are readable by owner or admin"
  on public.discovery_events for select using (user_id = auth.uid() or public.is_admin());

create policy "Push tokens are owned by authenticated user"
  on public.push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Settings are readable by all"
  on public.settings for select using (true);

create policy "Settings are writable by admin"
  on public.settings for all using (public.is_admin()) with check (public.is_admin());

create index if not exists posts_author_created_idx on public.posts(author_id, created_at desc);
create index if not exists posts_created_idx on public.posts(created_at desc);
create index if not exists posts_listing_feed_idx on public.posts (published_at desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and not is_blocked;
create index if not exists posts_search_document_idx on public.posts using gin (search_document);
create index if not exists posts_owner_status_idx on public.posts (author_id, updated_at desc) where deleted_at is null;
create index if not exists posts_marketplace_newest_idx on public.posts (published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_category_idx on public.posts (category_id, published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_price_asc_idx on public.posts (price_min asc nulls last, published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_price_desc_idx on public.posts (price_min desc nulls last, published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_rating_idx on public.posts (rating_average desc, published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_popularity_idx on public.posts (popularity_score desc, published_at desc, id desc)
  where status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists posts_marketplace_featured_idx on public.posts (featured_until, featured_at desc, id)
  where is_featured = true and status = 'published' and moderation_status = 'approved' and deleted_at is null and availability <> 'unavailable' and is_blocked = false;
create index if not exists listing_reports_open_idx on public.listing_reports (created_at desc) where status = 'open';
create index if not exists messages_sender_idx on public.messages(sender_id, timestamp);
create index if not exists messages_recipient_idx on public.messages(recipient_id, timestamp);
create index if not exists fabric_requests_buyer_idx on public.fabric_requests(buyer_id, created_at desc);
create index if not exists fabric_requests_seller_idx on public.fabric_requests(seller_id, created_at desc);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
create index if not exists web_push_subscriptions_user_idx on public.web_push_subscriptions(user_id);
create index if not exists discovery_events_user_idx on public.discovery_events(user_id, timestamp);
