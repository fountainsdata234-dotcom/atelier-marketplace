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

alter table public.merchant_credit_purchases
  add column if not exists charge_amount_kobo bigint,
  add column if not exists fee_kobo bigint;

alter table public.premium_payments
  add column if not exists charge_amount bigint,
  add column if not exists fee_amount bigint;

update public.merchant_credit_purchases
set charge_amount_kobo = coalesce(charge_amount_kobo, amount_kobo),
    fee_kobo = coalesce(fee_kobo, 0)
where charge_amount_kobo is null or fee_kobo is null;

update public.premium_payments
set charge_amount = coalesce(charge_amount, amount),
    fee_amount = coalesce(fee_amount, 0)
where charge_amount is null or fee_amount is null;

alter table public.merchant_credit_purchases
  drop constraint if exists merchant_credit_purchases_charge_amount_check,
  add constraint merchant_credit_purchases_charge_amount_check
    check (
      charge_amount_kobo is null
      or (
        charge_amount_kobo >= amount_kobo
        and fee_kobo is not null
        and charge_amount_kobo - fee_kobo = amount_kobo
      )
    );

alter table public.merchant_credit_purchases
  drop constraint if exists merchant_credit_purchases_fee_check,
  add constraint merchant_credit_purchases_fee_check
    check (fee_kobo is null or fee_kobo >= 0);

alter table public.premium_payments
  drop constraint if exists premium_payments_charge_amount_check,
  add constraint premium_payments_charge_amount_check
    check (
      charge_amount is null
      or (
        charge_amount >= amount
        and fee_amount is not null
        and charge_amount - fee_amount = amount
      )
    );

alter table public.premium_payments
  drop constraint if exists premium_payments_fee_check,
  add constraint premium_payments_fee_check
    check (fee_amount is null or fee_amount >= 0);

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

-- Every merchant receives 30 welcome bonus credits once. These are bonus credits,
-- expire after 30 days, are spent before purchased credits, and never replace
-- purchased balances or the 30-day entitlement for returning merchants.
create or replace function public.grant_merchant_welcome_credits(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_operation_id uuid;
  v_lot_id uuid;
  v_profile_name text;
begin
  if p_user_id is null then
    return false;
  end if;

  select role, coalesce(nullif(shop_name, ''), name, 'Merchant')
  into v_role, v_profile_name
  from public.profiles
  where id = p_user_id
  for update;
  if not found or v_role not in ('tailor', 'fabric_seller') then
    return false;
  end if;

  insert into public.merchant_credit_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  insert into public.merchant_credit_operations
    (user_id, idempotency_key, action, direction, credits)
  values
    (p_user_id, 'welcome-30-coins:' || p_user_id::text,
     'welcome_credits', 'bonus_grant', 30)
  on conflict (user_id, idempotency_key) do nothing
  returning id into v_operation_id;

  if v_operation_id is null then
    return false;
  end if;

  insert into public.merchant_credit_bonus_lots
    (user_id, granted_credits, remaining_credits, expires_at, source, source_id)
  values
    (p_user_id, 30, 30, now() + interval '30 days',
     'welcome_bonus', p_user_id::text)
  returning id into v_lot_id;

  insert into public.merchant_credit_ledger
    (operation_id, user_id, action, bonus_delta, bonus_allocations, audit_data)
  values
    (v_operation_id, p_user_id, 'welcome_credits', 30,
     jsonb_build_array(jsonb_build_object('lot_id', v_lot_id, 'credits', 30)),
     jsonb_build_object('welcome_credits', 30, 'expires_at',
       (now() + interval '30 days')::text));

  insert into public.messages (
    sender_id, sender_name, sender_role, recipient_id, recipient_name,
    content, timestamp, is_read, type, metadata
  )
  values (
    p_user_id, 'Fabsattire', 'admin', p_user_id, v_profile_name,
    'Welcome bonus credited: 30 free coins added to your wallet. Bonus coins expire after 30 days.',
    now(), false, 'transaction',
    jsonb_build_object(
      'kind', 'welcome_credits',
      'credits', 30,
      'expires_at', (now() + interval '30 days')::text
    )
  );

  return true;
end;
$$;

revoke all on function public.grant_merchant_welcome_credits(uuid)
  from public, anon, authenticated;
grant execute on function public.grant_merchant_welcome_credits(uuid)
  to service_role;

create or replace function public.grant_merchant_welcome_credits_after_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role in ('tailor', 'fabric_seller') then
    perform public.grant_merchant_welcome_credits(new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.grant_merchant_welcome_credits_after_profile_change()
  from public, anon, authenticated;

drop trigger if exists profiles_grant_welcome_merchant_credits_insert on public.profiles;
create trigger profiles_grant_welcome_merchant_credits_insert
after insert on public.profiles
for each row execute function public.grant_merchant_welcome_credits_after_profile_change();

drop trigger if exists profiles_grant_welcome_merchant_credits_role_update on public.profiles;
create trigger profiles_grant_welcome_merchant_credits_role_update
after update of role on public.profiles
for each row execute function public.grant_merchant_welcome_credits_after_profile_change();

do $$
declare
  v_profile record;
begin
  for v_profile in
    select id
    from public.profiles
    where role in ('tailor', 'fabric_seller')
    order by id
  loop
    perform public.grant_merchant_welcome_credits(v_profile.id);
  end loop;
end;
$$;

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
  v_charge_amount bigint;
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
  v_charge_amount := coalesce(v_purchase.charge_amount_kobo, v_purchase.amount_kobo);

  if coalesce(p_provider_data->>'reference', '') <> v_purchase.reference
    or coalesce(p_provider_data->>'amount', '') !~ '^[0-9]+$'
    or (p_provider_data->>'amount')::bigint <> v_charge_amount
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
      'charge_amount_kobo', coalesce(v_purchase.charge_amount_kobo, v_purchase.amount_kobo),
      'fee_kobo', coalesce(v_purchase.fee_kobo, 0),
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
  v_charge_amount bigint;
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

  v_charge_amount := coalesce(v_payment.charge_amount, v_payment.amount);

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
    or (p_provider_data->>'amount')::bigint <> v_charge_amount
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
      'charge_amount_kobo', v_charge_amount,
      'fee_kobo', coalesce(v_payment.fee_amount, v_charge_amount - v_payment.amount),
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

-- Replace the legacy listing publication functions. Draft creation is not billed.
-- New pending-review submissions and owned-draft publications charge the configured
-- product_publication cost on every publication; there is no 10-listing exemption.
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
    select credits into v_cost
    from public.merchant_credit_action_costs
    where action = 'product_publication' and active;
    if not found then
      raise exception 'Product publication cost is not configured' using errcode = 'P0001';
    end if;
    v_charge := v_cost;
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
  v_cost bigint;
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

  select credits into v_cost
  from public.merchant_credit_action_costs
  where action = 'product_publication' and active;
  if not found then
    raise exception 'Product publication cost is not configured' using errcode = 'P0001';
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
      credit_billing_status = 'charged',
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
