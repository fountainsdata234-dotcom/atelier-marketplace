create table if not exists public.admin_activity_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  event_type text not null,
  summary text not null,
  actor_id uuid,
  actor_name text not null default 'Visitor',
  actor_role text not null default '',
  actor_phone text not null default '',
  target_user_id uuid,
  target_name text not null default '',
  target_role text not null default '',
  target_phone text not null default '',
  listing_id uuid,
  listing_title text not null default '',
  listing_handle text not null default '',
  review_id uuid,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object')
);

comment on table public.admin_activity_log is
  'Admin-only site activity snapshots. Phone numbers are retained for at most 90 days.';

create index if not exists admin_activity_log_time_idx
  on public.admin_activity_log (occurred_at desc, id desc);
create index if not exists admin_activity_log_type_time_idx
  on public.admin_activity_log (event_type, occurred_at desc, id desc);
create index if not exists admin_activity_log_listing_idx
  on public.admin_activity_log (listing_id, occurred_at desc)
  where listing_id is not null;

alter table public.admin_activity_log enable row level security;
revoke all on public.admin_activity_log from public, anon, authenticated;
grant all on public.admin_activity_log to service_role;
grant usage, select on sequence public.admin_activity_log_id_seq to service_role;

create or replace function public.prune_admin_activity_log()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_count bigint;
begin
  delete from public.admin_activity_log
  where occurred_at < now() - interval '90 days';
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.prune_admin_activity_log() from public, anon, authenticated;
grant execute on function public.prune_admin_activity_log() to service_role;
