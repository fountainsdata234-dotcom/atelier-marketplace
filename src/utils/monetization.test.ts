import { describe, expect, it } from 'vitest';
import {
  FREE_MERCHANT_LISTING_SLOTS,
  FREE_POST_SLOTS,
  MAX_POST_SLOTS_PER_PURCHASE,
  POST_SLOT_PRICE_KOBO,
  PROMOTION_PLANS,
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
    expect(FREE_POST_SLOTS).toBe(20);
    expect(FREE_MERCHANT_LISTING_SLOTS).toBe(10);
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
      freeSlots: 10,
      remainingFreeSlots: 7,
      paidListingsAvailable: 3,
      totalAvailableListings: 13,
      creditsPerListing: 5,
    });
    expect(calculateMerchantListingUsage(10, 14, 5).totalAvailableListings).toBe(12);
  });

  it('does not count credit-funded listings when the publication cost is unavailable', () => {
    expect(calculateMerchantListingUsage(10, 100, null).totalAvailableListings).toBe(10);
    expect(calculateMerchantListingUsage(-2, -1, 0).totalAvailableListings).toBe(10);
  });
});
