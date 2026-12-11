import { describe, expect, it } from 'vitest';
import {
  FREE_POST_SLOTS,
  MAX_POST_SLOTS_PER_PURCHASE,
  POST_SLOT_PRICE_KOBO,
  PROMOTION_PLANS,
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
    expect(POST_SLOT_PRICE_KOBO).toBe(5_000);
    expect(MAX_POST_SLOTS_PER_PURCHASE).toBe(50);
    expect(PROMOTION_PLANS).toEqual({
      starter: { amount: 750_000, durationDays: 30, credits: 75, label: 'Starter' },
      professional: { amount: 3_000_000, durationDays: 180, credits: 400, label: 'Professional' },
      premium: { amount: 6_000_000, durationDays: 365, credits: 900, label: 'Premium' },
    });
  });
});
