import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FREE_MERCHANT_LISTING_SLOTS,
  FREE_POST_SLOTS,
  MAX_POST_SLOTS_PER_PURCHASE,
  POST_SLOT_PRICE_KOBO,
  PROMOTION_PLANS,
  WELCOME_MERCHANT_CREDITS,
  calculatePaystackCheckoutBreakdown,
  calculatePaystackLocalFeeKobo,
  calculateMerchantListingUsage,
  getPostSlotPurchaseAmount,
} from './monetization.js';

describe('merchant monetization terms', () => {
  it('calculates only whole post-slot purchases within the checkout limit', () => {
    expect(getPostSlotPurchaseAmount(1)).toBe(5_000);
    expect(getPostSlotPurchaseAmount(50)).toBe(250_000);
    expect(getPostSlotPurchaseAmount(0)).toBeNull();
    expect(getPostSlotPurchaseAmount(1.5)).toBeNull();
    expect(getPostSlotPurchaseAmount(51)).toBeNull();
  });

  it('keeps the free allowance, unit price, and promotion terms authoritative', () => {
    expect(FREE_POST_SLOTS).toBe(0);
    expect(FREE_MERCHANT_LISTING_SLOTS).toBe(0);
    expect(WELCOME_MERCHANT_CREDITS).toBe(30);
    expect(POST_SLOT_PRICE_KOBO).toBe(5_000);
    expect(MAX_POST_SLOTS_PER_PURCHASE).toBe(50);
    expect(PROMOTION_PLANS).toEqual({
      starter: { amount: 750_000, durationDays: 30, credits: 75, label: 'Starter' },
      professional: { amount: 3_000_000, durationDays: 180, credits: 400, label: 'Professional' },
      premium: { amount: 6_000_000, durationDays: 365, credits: 900, label: 'Premium' },
    });
  });

  it('adds credit-funded capacity to the remaining free listing allowance', () => {
    expect(calculateMerchantListingUsage(3, 15, 5)).toEqual({
      used: 3,
      freeSlots: 0,
      remainingFreeSlots: 0,
      paidListingsAvailable: 3,
      totalAvailableListings: 6,
      creditsPerListing: 5,
    });
    expect(calculateMerchantListingUsage(10, 14, 5).totalAvailableListings).toBe(12);
  });

  it('does not count credit-funded listings when the publication cost is unavailable', () => {
    expect(calculateMerchantListingUsage(10, 100, null).totalAvailableListings).toBe(10);
    expect(calculateMerchantListingUsage(-2, -1, 0).totalAvailableListings).toBe(0);
  });

  it('calculates local Paystack checkout gross-up without undercharging net revenue', () => {
    for (const netAmountKobo of [100_000, 250_000, 750_000, 3_000_000, 6_000_000, 20_000_000]) {
      const breakdown = calculatePaystackCheckoutBreakdown(netAmountKobo);
      expect(breakdown).not.toBeNull();
      if (!breakdown) continue;
      const fee = calculatePaystackLocalFeeKobo(breakdown.chargeAmountKobo);
      expect(fee).toBe(breakdown.feeKobo);
      expect(breakdown.chargeAmountKobo - fee).toBeGreaterThanOrEqual(netAmountKobo);
      expect(breakdown.chargeAmountKobo - 1 - calculatePaystackLocalFeeKobo(breakdown.chargeAmountKobo - 1))
        .toBeLessThan(netAmountKobo);
    }
  });

  it('uses Paystack fee tiers exactly for the flat-fee and cap boundaries', () => {
    expect(calculatePaystackLocalFeeKobo(249_999)).toBe(3_750);
    expect(calculatePaystackLocalFeeKobo(250_000)).toBe(13_750);
    expect(calculatePaystackLocalFeeKobo(20_000_000)).toBe(200_000);
  });

  it('migration replaces legacy free-publication RPC logic and fixes the messages table typo', () => {
    const migration = readFileSync(resolve(
      process.cwd(),
      'supabase/migrations/20261212000000_permanent_mailbox_and_premium_credits.sql',
    ), 'utf8');
    expect(migration).not.toContain('alter table public.messagesed');
    expect(migration).not.toMatch(/v_active_count[\s\S]{0,300}>= 10/);
    expect(migration).toContain("create or replace function public.create_merchant_product_post");
    expect(migration).toContain("create or replace function public.publish_merchant_product_post");
    expect(migration).toContain("Welcome bonus credited: 30 free coins");
  });
});
