begin;

alter table public.messages
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.profiles
  add column if not exists promotion_collection_slots integer not null default 0
    check (promotion_collection_slots >= 0);

alter table public.messages
  drop constraint if exists messages_type_check;
alter table public.messages
  add constraint messages_type_check
  check (type in ('chat', 'general', 'client_request', 'transaction'));

create index if not exists messages_mailbox_type_timestamp_idx
  on public.messages (recipient_id, type, timestamp desc);

create unique index if not exists messages_transaction_reference_idx
  on public.messages ((metadata->>'reference'))
  where type = 'transaction' and nullif(metadata->>'reference', '') is not null;

create or replace function public.protect_promotion_payment_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
    and current_user not in ('postgres', 'supabase_admin')
    and (
      new.is_promoted is distinct from old.is_promoted
      or new.promotion_expires_at is distinct from old.promotion_expires_at
      or new.promotion_collection_slots is distinct from old.promotion_collection_slots
    ) then
    raise exception 'Promotion fields are managed by verified payment fulfillment'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_promotion_payment_columns on public.profiles;
create trigger protect_promotion_payment_columns
before update of is_promoted, promotion_expires_at, promotion_collection_slots
on public.profiles
for each row execute function public.protect_promotion_payment_columns();

create or replace function public.protect_mailbox_records()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
    and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Mailbox writes are restricted to the server'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_mailbox_records_insert on public.messages;
create trigger protect_mailbox_records_insert
before insert on public.messages
for each row execute function public.protect_mailbox_records();

drop trigger if exists protect_mailbox_records_update on public.messages;
create trigger protect_mailbox_records_update
before update on public.messages
for each row execute function public.protect_mailbox_records();

drop trigger if exists protect_mailbox_records_delete on public.messages;
create trigger protect_mailbox_records_delete
before delete on public.messages
for each row execute function public.protect_mailbox_records();

revoke all on table public.messages from public, anon, authenticated;
grant all on table public.messages to service_role;

revoke all on function public.protect_promotion_payment_columns()
  from public, anon, authenticated;
revoke all on function public.protect_mailbox_records()
  from public, anon, authenticated;

insert into public.marketplace_abuse_rate_config
  (action, window_seconds, account_limit, session_limit)
values
  ('direct_message', 3600, 30, 30)
on conflict (action) do update
set window_seconds = excluded.window_seconds,
    account_limit = excluded.account_limit,
    session_limit = excluded.session_limit;

-- Credit purchases remain permanent in the mailbox. Existing successful purchases
-- receive a receipt without changing their already-granted balance.
insert into public.messages (
  sender_id,
  sender_name,
  sender_role,
  recipient_id,
  recipient_name,
  content,
  timestamp,
  is_read,
  type,
  metadata
)
select
  purchase.user_id,
  'Fabsattire',
  'admin',
  purchase.user_id,
  coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
  format(
    'Credit purchase confirmed: %s credits added for %s NGN. Reference: %s',
    purchase.credits,
    purchase.amount_kobo / 100,
    purchase.reference
  ),
  coalesce(purchase.fulfilled_at, purchase.updated_at, purchase.created_at),
  false,
  'transaction',
  jsonb_build_object(
    'kind', 'credit_purchase',
    'reference', purchase.reference,
    'package_key', purchase.package_key,
    'credits', purchase.credits,
    'amount_kobo', purchase.amount_kobo,
    'currency', purchase.currency
  )
from public.merchant_credit_purchases purchase
join public.profiles profile on profile.id = purchase.user_id
where purchase.status = 'successful'
on conflict ((metadata->>'reference')) where type = 'transaction'
  and nullif(metadata->>'reference', '') is not null
do nothing;

insert into public.messages (
  sender_id,
  sender_name,
  sender_role,
  recipient_id,
  recipient_name,
  content,
  timestamp,
  is_read,
  type,
  metadata
)
select
  payment.user_id,
  'Fabsattire',
  'admin',
  payment.user_id,
  coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
  format(
    'Post slot purchase confirmed: %s slot%s added. Reference: %s',
    payment.quantity,
    case when payment.quantity = 1 then '' else 's' end,
    payment.reference
  ),
  coalesce(payment.updated_at, payment.created_at),
  false,
  'transaction',
  jsonb_build_object(
    'kind', 'post_slot_purchase',
    'reference', payment.reference,
    'quantity', payment.quantity,
    'amount_kobo', payment.amount,
    'currency', payment.currency
  )
from public.post_slot_payments payment
join public.profiles profile on profile.id = payment.user_id
where payment.status = 'successful'
on conflict ((metadata->>'reference')) where type = 'transaction'
  and nullif(metadata->>'reference', '') is not null
do nothing;

insert into public.messages (
  sender_id,
  sender_name,
  sender_role,
  recipient_id,
  recipient_name,
  content,
  timestamp,
  is_read,
  type,
  metadata
)
select
  payment.user_id,
  'Fabsattire',
  'admin',
  payment.user_id,
  coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
  format(
    'Collection slot purchase confirmed: 1 slot added. Reference: %s',
    payment.reference
  ),
  coalesce(payment.updated_at, payment.created_at),
  false,
  'transaction',
  jsonb_build_object(
    'kind', 'collection_slot_purchase',
    'reference', payment.reference,
    'quantity', 1,
    'amount_kobo', payment.amount,
    'currency', payment.currency
  )
from public.collection_slot_payments payment
join public.profiles profile on profile.id = payment.user_id
where payment.status = 'successful'
on conflict ((metadata->>'reference')) where type = 'transaction'
  and nullif(metadata->>'reference', '') is not null
do nothing;

-- Existing premium purchases receive permanent receipts. Legacy purchases do not
-- receive retroactive credits because their original fulfillment terms differ.
insert into public.messages (
  sender_id,
  sender_name,
  sender_role,
  recipient_id,
  recipient_name,
  content,
  timestamp,
  is_read,
  type,
  metadata
)
select
  payment.user_id,
  'Fabsattire',
  'admin',
  payment.user_id,
  coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
  format(
    'Promotion plan activated: %s for %s days. Reference: %s',
    initcap(payment.plan_id),
    case payment.plan_id
      when 'starter' then 30
      when 'professional' then 180
      when 'premium' then 365
      else 0
    end,
    payment.reference
  ),
  coalesce(payment.activated_at, payment.updated_at, payment.created_at),
  false,
  'transaction',
  jsonb_build_object(
    'kind', 'premium_plan',
    'reference', payment.reference,
    'plan_id', payment.plan_id,
    'amount_kobo', payment.amount,
    'currency', payment.currency,
    'credits_awarded', 0,
    'legacy_receipt', true
  )
from public.premium_payments payment
join public.profiles profile on profile.id = payment.user_id
where payment.status = 'successful'
on conflict ((metadata->>'reference')) where type = 'transaction'
  and nullif(metadata->>'reference', '') is not null
do nothing;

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

  select *
  into v_purchase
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
  select *
  into v_wallet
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

  insert into public.messages (
    sender_id,
    sender_name,
    sender_role,
    recipient_id,
    recipient_name,
    content,
    timestamp,
    is_read,
    type,
    metadata
  )
  select
    v_purchase.user_id,
    'Fabsattire',
    'admin',
    v_purchase.user_id,
    coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
    format(
      'Credit purchase confirmed: %s credits added for %s NGN. Reference: %s',
      v_purchase.credits,
      v_purchase.amount_kobo / 100,
      v_purchase.reference
    ),
    now(),
    false,
    'transaction',
    jsonb_build_object(
      'kind', 'credit_purchase',
      'reference', v_purchase.reference,
      'package_key', v_purchase.package_key,
      'credits', v_purchase.credits,
      'amount_kobo', v_purchase.amount_kobo,
      'currency', v_purchase.currency
    )
  from public.profiles profile
  where profile.id = v_purchase.user_id;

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
  v_credits bigint;
  v_operation_id uuid;
  v_wallet public.merchant_credit_wallets%rowtype;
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
      v_expected_amount := 750000;
      v_expected_days := 30;
      v_credits := 75;
    when 'professional' then
      v_expected_amount := 3000000;
      v_expected_days := 180;
      v_credits := 400;
    when 'premium' then
      v_expected_amount := 6000000;
      v_expected_days := 365;
      v_credits := 900;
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
    or (p_provider_data->>'amount')::bigint <> v_payment.amount
    or upper(coalesce(p_provider_data->>'currency', '')) <> v_payment.currency
    or lower(coalesce(p_provider_data->>'status', '')) <> 'success' then
    raise exception 'Promotion provider payment details do not match' using errcode = '22023';
  end if;

  v_expires_at := greatest(now(), coalesce(v_existing_expiry, now()))
    + make_interval(days => v_expected_days);

  insert into public.merchant_credit_wallets (user_id)
  values (v_payment.user_id)
  on conflict (user_id) do nothing;
  select *
  into v_wallet
  from public.merchant_credit_wallets
  where user_id = v_payment.user_id
  for update;

  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits)
  values
    (v_payment.user_id, 'premium-plan:' || v_payment.reference, 'premium_plan_credits', 'purchased_grant', v_credits)
  returning id into v_operation_id;

  update public.merchant_credit_wallets
  set purchased_credits = purchased_credits + v_credits,
      updated_at = now()
  where user_id = v_payment.user_id
  returning * into v_wallet;

  insert into public.merchant_credit_ledger
    (operation_id, user_id, action, purchased_delta, audit_data)
  values
    (v_operation_id, v_payment.user_id, 'premium_plan_credits', v_credits,
     jsonb_build_object(
       'reference', v_payment.reference,
       'plan_id', v_payment.plan_id,
       'duration_days', v_expected_days
     ));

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
      promotion_collection_slots = greatest(0, promotion_collection_slots) + 10,
      updated_at = now()
  where id = v_payment.user_id;

  insert into public.messages (
    sender_id,
    sender_name,
    sender_role,
    recipient_id,
    recipient_name,
    content,
    timestamp,
    is_read,
    type,
    metadata
  )
  select
    v_payment.user_id,
    'Fabsattire',
    'admin',
    v_payment.user_id,
    coalesce(nullif(profile.shop_name, ''), profile.name, 'Merchant'),
    format(
      'Promotion plan activated: %s for %s days. Included credits: %s. Reference: %s',
      initcap(v_payment.plan_id),
      v_expected_days,
      v_credits,
      v_payment.reference
    ),
    now(),
    false,
    'transaction',
    jsonb_build_object(
      'kind', 'premium_plan',
      'reference', v_payment.reference,
      'plan_id', v_payment.plan_id,
      'amount_kobo', v_payment.amount,
      'currency', v_payment.currency,
      'credits_awarded', v_credits,
      'duration_days', v_expected_days
    )
  from public.profiles profile
  where profile.id = v_payment.user_id;

  return v_expires_at;
end;
$$;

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
  v_promotion_slots integer;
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

  select promotion_collection_slots
  into v_promotion_slots
  from public.profiles
  where id = p_user_id
  for update;

  if v_promotion_slots > 0 then
    v_cost := 0;
    update public.profiles
    set promotion_collection_slots = promotion_collection_slots - 1,
        updated_at = now()
    where id = p_user_id;
  else
    select credits into v_cost from public.merchant_credit_action_costs
    where action = 'collection_creation' and active;
    if not found then
      raise exception 'Collection creation cost is not configured' using errcode = 'P0001';
    end if;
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

update public.profiles
set promotion_collection_slots = 10,
    updated_at = now()
where is_promoted = true
  and (promotion_expires_at is null or promotion_expires_at > now())
  and promotion_collection_slots = 0;

revoke all on function public.activate_premium_payment(text, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.activate_premium_payment(text, integer, jsonb)
  to service_role;

commit;
