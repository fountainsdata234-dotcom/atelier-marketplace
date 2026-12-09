export const FREE_POST_SLOTS = 20;
export const POST_SLOT_PRICE_KOBO = 5_000;
export const MAX_POST_SLOTS_PER_PURCHASE = 50;

export const PROMOTION_PLANS = {
  starter: { amount: 500_000, durationDays: 30 },
  professional: { amount: 2_500_000, durationDays: 180 },
  premium: { amount: 5_000_000, durationDays: 365 },
} as const;

export type PromotionPlanId = keyof typeof PROMOTION_PLANS;

export interface PostSlotUsage {
  used: number;
  limit: number;
  remaining: number;
  freeSlots: number;
  purchasedSlots: number;
}

export const getPostSlotPurchaseAmount = (quantity: number): number | null => (
  Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_POST_SLOTS_PER_PURCHASE
    ? quantity * POST_SLOT_PRICE_KOBO
    : null
);
