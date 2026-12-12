export const FREE_POST_SLOTS = 20;
export const FREE_MERCHANT_LISTING_SLOTS = 10;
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

export interface MerchantListingUsage {
  used: number;
  freeSlots: number;
  remainingFreeSlots: number;
  paidListingsAvailable: number;
  totalAvailableListings: number;
  creditsPerListing: number | null;
}

export const calculateMerchantListingUsage = (
  used: number,
  totalCredits: number,
  creditsPerListing: number | null,
): MerchantListingUsage => {
  const activeListings = Number.isFinite(used) ? Math.max(0, Math.floor(used)) : 0;
  const availableCredits = Number.isFinite(totalCredits) ? Math.max(0, Math.floor(totalCredits)) : 0;
  const listingCost = Number.isSafeInteger(creditsPerListing) && Number(creditsPerListing) > 0
    ? Number(creditsPerListing)
    : null;
  const remainingFreeSlots = Math.max(0, FREE_MERCHANT_LISTING_SLOTS - activeListings);
  const paidListingsAvailable = listingCost ? Math.floor(availableCredits / listingCost) : 0;

  return {
    used: activeListings,
    freeSlots: FREE_MERCHANT_LISTING_SLOTS,
    remainingFreeSlots,
    paidListingsAvailable,
    totalAvailableListings: activeListings + remainingFreeSlots + paidListingsAvailable,
    creditsPerListing: listingCost,
  };
};

export const getPostSlotPurchaseAmount = (quantity: number): number | null => (
  Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_POST_SLOTS_PER_PURCHASE
    ? quantity * POST_SLOT_PRICE_KOBO
    : null
);
