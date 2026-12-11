export const FREE_POST_SLOTS = 20;
export const POST_SLOT_PRICE_KOBO = 5_000;
export const MAX_POST_SLOTS_PER_PURCHASE = 50;

export const PROMOTION_PLANS = {
  starter: {
    amount: 750_000,
    durationDays: 30,
    credits: 75,
    label: 'Starter',
  },
  professional: {
    amount: 3_000_000,
    durationDays: 180,
    credits: 400,
    label: 'Professional',
  },
  premium: {
    amount: 6_000_000,
    durationDays: 365,
    credits: 900,
    label: 'Premium',
  },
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
