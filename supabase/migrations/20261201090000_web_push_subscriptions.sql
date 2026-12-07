create table if not exists public.web_push_subscriptions (
  endpoint_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.web_push_subscriptions enable row level security;

create index if not exists web_push_subscriptions_user_idx
  on public.web_push_subscriptions(user_id);
