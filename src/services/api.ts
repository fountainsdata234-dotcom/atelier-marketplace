import { AdminActivityLogFilters, AdminActivityLogPage, AdminPromoPlan, AppNotification, BroadcastMessage, ClothPost, DirectMessage, FabricRequest, PublicSellerCollection, SellerCollection, User, UserLocation, DiscoveryEvent, DiscoveryEventType, ListingImageAsset, ListingReport, LocationCity, LocationCountry, LocationCurrency, LocationRegion, MarketplaceAbuseFlag, MarketplaceFeedPage, MarketplaceFeedQuery, MarketplaceTrendingPage, MarketplaceTrendingQuery, MarketplaceTrendEventType, MarketplaceReviewType, MarketplaceReviewModerationStatus, MarketplaceReviewsPage, MarketplaceReview, MarketplaceReviewQueueItem, RecommendationPreferences, NearbySellerMatch, ReverseGeocodedBusinessLocation, BusinessLocationSearchResult, TailorStory, MarketplaceStyleReference, MarketplaceStyleReferencePage } from '../types';

import { getAuthToken, isSupabaseAuthReady } from './auth';
import { uploadFormDataWithProgress } from './mediaUpload';
import { customerMessageForHttpError, customerMessageForNetworkError, safeCustomerErrorMessage } from '../utils/customerMessages';
import { MAX_IMAGE_UPLOAD_BYTES, getStoryUploadMimeType, getStoryUploadSizeError, getStoryUploadTypeError } from '../utils/mediaLimits';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import type { PostSlotUsage } from '../utils/monetization';

const API_URL = resolveApiBaseUrl(window.location.hostname, window.location.origin, import.meta.env.VITE_API_URL);
const PUBLIC_READ_CACHE_TTL_MS = 60_000;
const API_REQUEST_TIMEOUT_MS = 20_000;
const AI_REQUEST_TIMEOUT_MS = 90_000;
const GET_RETRY_DELAYS_MS = [750, 1_500];
const publicReadCache = new Map<string, { expiresAt: number; value: unknown }>();
const inFlightPublicReads = new Map<string, Promise<unknown>>();
let adminAiRoutesReady: Promise<unknown> | null = null;

export interface StoryUploadAsset {
  url: string;
  thumbnailUrl: string;
  publicId: string;
  mediaType: 'image' | 'video';
}

export interface MerchantCreditPackage {
  id: string;
  name: string;
  priceNgn: number;
  feeNgn?: number;
  chargeAmountNgn?: number;
  credits: number;
  label?: string;
  isActive: boolean;
}

export interface MerchantCreditMission {
  id: string;
  name: string;
  description: string;
  rewardCredits: number;
  progress: number;
  target: number;
  status: 'available' | 'in_progress' | 'claimable' | 'claimed';
}

export interface MerchantCreditSnapshot {
  listingUsage: {
    used: number;
    freeSlots: number;
    remainingFreeSlots: number;
    paidListingsAvailable: number;
    totalAvailableListings: number;
    creditsPerListing: number | null;
  };
  creditCosts: {
    productPublication: number | null;
    collectionCreation: number | null;
    storyCreation: number | null;
  };
  wallet: {
    purchasedCredits: number;
    bonusCredits: number;
    totalCredits: number;
  };
  packages: MerchantCreditPackage[];
  history: Array<{ id: string; action: string; credits: number; createdAt: string; description: string }>;
  historyNextCursor: string | null;
  missions: MerchantCreditMission[];
}

function ensureAdminAiRoutes() {
  if (!adminAiRoutesReady) {
    adminAiRoutesReady = request<User[]>('/api/admin/users')
      .catch(error => {
        adminAiRoutesReady = null;
        throw error;
      });
  }
  return adminAiRoutesReady;
}

function getMarketplaceSessionId() {
  const key = 'atelier_marketplace_session_v1';
  const existing = sessionStorage.getItem(key);
  if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
    return existing;
  }
  const sessionId = crypto.randomUUID();
  sessionStorage.setItem(key, sessionId);
  return sessionId;
}

async function getAuthTokenForRequest() {
  if (!navigator.onLine || !isSupabaseAuthReady) return null;
  return getAuthToken();
}

function isCacheablePublicRead(path: string, method: string, token: string | null) {
  if (method !== 'GET' || token) return false;
  return path === '/api/posts'
    || path === '/api/promo-plans'
    || path.startsWith('/api/location/')
    || path.startsWith('/api/marketplace/feed?')
    || path.startsWith('/api/marketplace/trending?')
    || /^\/api\/reviews\/(?:listing|seller)\/[0-9a-f-]+(?:\?.*)?$/i.test(path);
}

function isPublicMarketplaceRead(path: string, method: string) {
  return method === 'GET'
    && (path.startsWith('/api/marketplace/feed?') || path.startsWith('/api/marketplace/trending?'));
}

function publicReadCacheTtl(path: string) {
  if (path.startsWith('/api/marketplace/trending?')) return 120_000;
  if (path.startsWith('/api/marketplace/feed?') || path === '/api/posts') return 30_000;
  if (path.startsWith('/api/reviews/')) return 60_000;
  if (path.startsWith('/api/location/countries/') && path.includes('/cities?')) return 3_600_000;
  if (path.startsWith('/api/location/')) return 86_400_000;
  return PUBLIC_READ_CACHE_TTL_MS;
}

function invalidatePublicReadCache(path: string) {
  if (/^\/api\/(?:posts|promo-plans|admin\/listings|admin\/listings\/moderation|admin\/users|users\/[^/]+\/(?:profile|follow)|reviews|sellers\/review-summaries|me\/recommendation-feedback)/.test(path)) {
    publicReadCache.clear();
  }
}

async function request<T>(path: string, options: RequestInit = {}, hasRetried = false) {
  const method = (options.method || 'GET').toUpperCase();
  const isPublicRead = method === 'GET'
    && (['/api/posts', '/api/users', '/api/promo-plans', '/api/public/seller-collections'].includes(path)
      || path.startsWith('/api/marketplace/style-references?')
      || path.startsWith('/api/location/'));
  let token: string | null;
  try {
    token = isPublicRead ? null : await getAuthTokenForRequest();
  } catch (error) {
    throw new Error(safeCustomerErrorMessage(error, 'Please sign in again to continue.'));
  }
  if (path.startsWith('/api/messages') && !token) {
    throw new Error('Please sign in to view your messages.');
  }
  if (path.startsWith('/api/notifications') && !token) {
    throw new Error('Please sign in to view your notifications.');
  }
  if (path.startsWith('/api/inbox') && !token) {
    throw new Error('Please sign in to view your inbox.');
  }
  if (path === '/api/profile' && !token) {
    throw new Error('Please sign in again to continue.');
  }
  const cacheable = isCacheablePublicRead(path, method, token);
  if (cacheable) {
    const cached = publicReadCache.get(path);
    if (cached && cached.expiresAt > Date.now()) return cached.value as T;
    const inFlight = inFlightPublicReads.get(path);
    if (inFlight) return inFlight as Promise<T>;
    const pending = performRequest<T>(path, options, token, hasRetried)
      .then(value => {
        if (publicReadCache.size >= 100 && !publicReadCache.has(path)) {
          const oldestPath = publicReadCache.keys().next().value;
          if (oldestPath) publicReadCache.delete(oldestPath);
        }
        publicReadCache.set(path, {
          expiresAt: Date.now() + publicReadCacheTtl(path),
          value,
        });
        return value;
      })
      .catch(error => {
        if (!cached) throw error;
        if (import.meta.env.DEV) console.warn('Public marketplace data could not be refreshed.', error);
        return cached.value as T;
      })
      .finally(() => inFlightPublicReads.delete(path));
    inFlightPublicReads.set(path, pending);
    return pending;
  }
  return performRequest<T>(path, options, token, hasRetried);
}

async function performRequest<T>(
  path: string,
  options: RequestInit,
  token: string | null,
  hasRetried: boolean,
  retryAttempt = 0,
) {
  const method = (options.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const timeoutMs = path.startsWith('/api/assistant/') || path.startsWith('/api/admin/ai/') || path === '/api/admin/users'
    ? AI_REQUEST_TIMEOUT_MS
    : API_REQUEST_TIMEOUT_MS;
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (error) {
    if (method === 'GET' && retryAttempt < GET_RETRY_DELAYS_MS.length && navigator.onLine) {
      await new Promise<void>(resolve => window.setTimeout(resolve, GET_RETRY_DELAYS_MS[retryAttempt]));
      return performRequest<T>(path, options, token, hasRetried, retryAttempt + 1);
    }
    if (token && isPublicMarketplaceRead(path, method)) {
      if (import.meta.env.DEV) console.warn('Retrying public marketplace data without account-specific details.', error);
      return performRequest<T>(path, options, null, hasRetried);
    }
    throw new Error(customerMessageForNetworkError(error));
  } finally {
    window.clearTimeout(timeout);
  }
  if (response.status === 401 && token && !hasRetried) {
    return request<T>(path, options, true);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 403 && body.code === 'ACCOUNT_BLOCKED' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('atelier_account_blocked'));
    }
    const requestError = new Error(customerMessageForHttpError(response.status, body.error, path, body.code));
    if ([502, 503, 504].includes(response.status)
      && method === 'GET'
      && retryAttempt < GET_RETRY_DELAYS_MS.length) {
      await new Promise<void>(resolve => window.setTimeout(resolve, GET_RETRY_DELAYS_MS[retryAttempt]));
      return performRequest<T>(path, options, token, hasRetried, retryAttempt + 1);
    }
    if ([502, 503, 504].includes(response.status)
      && token
      && isPublicMarketplaceRead(path, method)) {
      if (import.meta.env.DEV) console.warn('Retrying public marketplace data without account-specific details.', requestError);
      return performRequest<T>(path, options, null, hasRetried);
    }
    throw requestError;
  }
  if (method !== 'GET') invalidatePublicReadCache(path);
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const api = {
  submitContactMessage: (message: { name: string; email: string; subject: string; message: string; website?: string }) =>
    request<{ ok: boolean }>('/api/contact', {
      method: 'POST',
      body: JSON.stringify(message),
    }),
  getStories: () => request<TailorStory[]>('/api/stories'),
  uploadStoryMedia: async (file: File, onProgress?: (progress: number) => void): Promise<StoryUploadAsset> => {
    const typeError = getStoryUploadTypeError(file);
    if (typeError) throw new Error(typeError);
    const sizeError = getStoryUploadSizeError(file);
    if (sizeError) throw new Error(sizeError);
    const mimeType = getStoryUploadMimeType(file);
    if (!mimeType) throw new Error('Choose a supported photo or video file for your story.');
    const token = await getAuthTokenForRequest();
    const formData = new FormData();
    const uploadFile = file.type === mimeType ? file : new File([file], file.name, { type: mimeType });
    formData.append('image', uploadFile, file.name);
    formData.append('folder', 'stories');
    const uploaded = await uploadFormDataWithProgress<{ url: string; thumbnailUrl?: string; publicId: string; mediaType?: string }>(`${API_URL}/api/upload`, formData, token, onProgress);
    if (!uploaded.url || !uploaded.publicId) throw new Error("We couldn't finish uploading your story. Please try again.");
    return {
      url: uploaded.url,
      thumbnailUrl: uploaded.thumbnailUrl || uploaded.url,
      publicId: uploaded.publicId,
      mediaType: uploaded.mediaType === 'video' || mimeType.startsWith('video/') ? 'video' : 'image',
    };
  },
  publishStory: (asset: StoryUploadAsset, caption = '') =>
    request<TailorStory>('/api/stories', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({
        mediaUrl: asset.url,
        cloudinaryPublicId: asset.publicId,
        mediaType: asset.mediaType,
        thumbnailUrl: asset.thumbnailUrl,
        caption,
      }),
    }),
  discardStoryUpload: (asset: StoryUploadAsset) =>
    request<{ ok: boolean }>('/api/stories/upload', {
      method: 'DELETE',
      body: JSON.stringify({
        mediaUrl: asset.url,
        cloudinaryPublicId: asset.publicId,
        mediaType: asset.mediaType,
      }),
    }),
  deleteStory: (storyId: string) => request<void>(`/api/stories/${encodeURIComponent(storyId)}`, { method: 'DELETE' }),
  recordStoryView: (storyId: string) => request<{ viewCount: number }>(`/api/stories/${encodeURIComponent(storyId)}/view`, { method: 'POST' }),
  toggleStoryLike: (storyId: string) => request<{ isLiked: boolean; likeCount: number }>(`/api/stories/${encodeURIComponent(storyId)}/like`, { method: 'POST' }),
  initializePaystackPayment: (planId: string) => request<{ authorizationUrl: string; reference: string; netAmountNgn: number; feeNgn: number; chargeAmountNgn: number }>('/api/paystack/initialize', {
    method: 'POST',
    cache: 'no-store',
    body: JSON.stringify({ planId }),
  }),
  verifyPaystackPayment: (reference: string) => request<{ status: string; isPromoted?: boolean; expiresAt?: string }>(`/api/paystack/verify?reference=${encodeURIComponent(reference)}`),
  getMerchantCredits: () => request<MerchantCreditSnapshot>('/api/merchant-credits', { cache: 'no-store' }),
  initializeMerchantCreditPurchase: (packageId: string) => request<{ authorizationUrl: string; reference: string; netAmountNgn: number; feeNgn: number; chargeAmountNgn: number }>('/api/merchant-credits/purchases/initialize', {
    method: 'POST',
    cache: 'no-store',
    body: JSON.stringify({ packageId }),
  }),
  verifyMerchantCreditPurchase: (reference: string) => request<{ status: 'successful' | 'pending'; credits?: number; packageId?: string }>(`/api/merchant-credits/purchases/verify?reference=${encodeURIComponent(reference)}`),
  claimMerchantCreditMission: (missionId: string) => request<{ creditsAwarded: number; alreadyClaimed?: boolean }>(
    `/api/merchant-credits/missions/${encodeURIComponent(missionId)}/claim`,
    { method: 'POST', headers: { 'X-Idempotency-Key': crypto.randomUUID() } },
  ),
  boostMerchantListing: (postId: string) => request<{ postId: string; boostedForHours: number }>('/api/merchant-credits/actions/boost', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ postId }),
  }),
  getPostSlotUsage: () => request<PostSlotUsage>('/api/post-slots/usage'),
  initializePostSlotPayment: (quantity: number) => request<{ authorizationUrl: string; reference: string }>('/api/post-slots/initialize', {
    method: 'POST',
    cache: 'no-store',
    body: JSON.stringify({ quantity }),
  }),
  verifyPostSlotPayment: (reference: string) => request<{ status: string; purchasedSlots?: number; quantity?: number }>(`/api/post-slots/verify?reference=${encodeURIComponent(reference)}`),
  getLocationCountries: () => request<LocationCountry[]>('/api/location/countries'),
  getLocationCurrencies: () => request<LocationCurrency[]>('/api/location/currencies'),
  resolveMapLocations: (locations: Array<{ id: string; location: UserLocation }>) => request<Array<{ id: string; location: UserLocation }>>('/api/location/resolve', {
    method: 'POST',
    body: JSON.stringify({ locations }),
  }),
  reverseGeocodeBusinessLocation: (coordinates: { lat: number; lng: number; accuracyMeters: number }) => request<ReverseGeocodedBusinessLocation>('/api/location/reverse-business', {
    method: 'POST',
    body: JSON.stringify(coordinates),
  }),
  searchBusinessLocations: (query: string) => request<BusinessLocationSearchResult[]>(`/api/location/search-business?q=${encodeURIComponent(query)}`),
  saveBusinessLocation: (confirmationToken: string, businessAddress: string) => request<UserLocation>('/api/profile/business-location', {
    method: 'PUT',
    body: JSON.stringify({ confirmationToken, businessAddress, confirmBusinessLocation: true }),
  }),
  getNearbySellers: (coordinates: { lat: number; lng: number }, radiusKm: number) => {
    const query = new URLSearchParams({ lat: String(coordinates.lat), lng: String(coordinates.lng), radiusKm: String(radiusKm) });
    return request<NearbySellerMatch[]>(`/api/sellers/nearby?${query}`);
  },
  getLocationRegions: (countryCode: string) => request<LocationRegion[]>(`/api/location/countries/${encodeURIComponent(countryCode)}/states`),
  searchLocationCities: (countryCode: string, regionCode: string, query: string) => {
    const search = new URLSearchParams({ q: query });
    return request<LocationCity[]>(`/api/location/countries/${encodeURIComponent(countryCode)}/states/${encodeURIComponent(regionCode)}/cities?${search}`);
  },
  getUsers: () => request<User[]>('/api/users'),
  refreshUsers: () => {
    publicReadCache.delete('/api/users');
    inFlightPublicReads.delete('/api/users');
    return performRequest<User[]>('/api/users', { cache: 'no-store' }, null, false);
  },
  getAdminUsers: () => request<User[]>('/api/admin/users'),
  getAdminActivityLog: (limit = 50, cursor?: string, filters?: AdminActivityLogFilters) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    if (filters) {
      params.set('startAt', filters.startAt);
      params.set('endAt', filters.endAt);
      params.set('search', filters.search);
      params.set('category', filters.category);
    }
    return request<AdminActivityLogPage>(`/api/admin/activity-log?${params.toString()}`, { cache: 'no-store' });
  },
  deleteAdminActivityLog: (payload: { ids: string[] } | { startAt: string; endAt: string }) =>
    request<{ deletedCount: number }>('/api/admin/activity-log', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }),
  refreshAdminUsers: () => request<User[]>('/api/admin/users', { cache: 'no-store' }),
  getProviderTelemetry: () => request<{
    ok: boolean;
    updatedAt: string;
    providers: Record<string, {
      label: string;
      unit: string;
      available: boolean;
      usage?: { used: number; total: number; remaining: number; percentUsed: number };
      details?: string;
      raw?: Record<string, unknown>;
      metrics?: string;
      measurements?: Array<{ label: string; value: number; unit: string }>;
      analytics?: Array<{ label: string; endpoint: string; available: boolean; data?: unknown; details?: string }>;
    }>;
  }>('/api/admin/telemetry/providers', { cache: 'no-store' }),
  getMerchantCreditAdminConfig: () => request<{
    packages: Array<{ package_key: string; display_name: string; price_kobo: number; credits: number; recommended: boolean; best_value: boolean; active: boolean; sort_order: number }>;
    costs: Array<{ action: string; credits: number; active: boolean }>;
    bonusGrants: Array<{ id: string; user_id: string; purchased_delta: number; bonus_delta: number; audit_data: Record<string, unknown>; created_at: string }>;
  }>('/api/admin/merchant-credits/config', { cache: 'no-store' }),
  saveMerchantCreditPackages: (packages: Array<{ packageKey: string; displayName: string; priceKobo: number; credits: number; recommended: boolean; bestValue: boolean; active: boolean; sortOrder: number }>) =>
    request<void>('/api/admin/merchant-credits/packages', { method: 'PUT', body: JSON.stringify({ packages }) }),
  saveMerchantCreditActionCosts: (costs: Array<{ action: string; credits: number; active: boolean }>) =>
    request<void>('/api/admin/merchant-credits/action-costs', { method: 'PUT', body: JSON.stringify({ costs }) }),
  grantMerchantCreditBonus: (grant: { userId: string; credits: number; reason: string; expiresAt: string }) =>
    request<{ operation_id: string; already_processed: boolean }>('/api/admin/merchant-credits/bonus-grants', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify(grant),
    }),
  getProfile: () => request<Partial<User>>('/api/profile'),
  getSellerCollections: () => request<SellerCollection[]>('/api/seller-collections'),
  getPublicSellerCollections: () => request<SellerCollection[]>('/api/public/seller-collections'),
  getPublicSellerCollection: (handle: string, collectionId: string) => request<PublicSellerCollection>(
    `/api/public/share/collections/${encodeURIComponent(handle)}/${encodeURIComponent(collectionId)}`,
  ),
  saveSellerCollection: (collection: Pick<SellerCollection, 'title' | 'description' | 'imageUrls'>) => request<SellerCollection>('/api/seller-collections', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(collection),
  }),
  deleteSellerCollection: (collectionId: string) => request<void>(`/api/seller-collections/${encodeURIComponent(collectionId)}`, { method: 'DELETE' }),
  getMarketplaceStyleReferences: (offset = 0, limit = 15) => request<MarketplaceStyleReferencePage>(
    `/api/marketplace/style-references?offset=${encodeURIComponent(String(offset))}&limit=${encodeURIComponent(String(limit))}`,
  ),
  uploadAdminStyleReferences: async (files: File[], onProgress?: (progress: number) => void) => {
    if (files.length < 1 || files.length > 10) throw new Error('Choose between 1 and 10 style reference images at a time.');
    const oversizedFile = files.find(file => file.size > MAX_IMAGE_UPLOAD_BYTES);
    if (oversizedFile) throw new Error('Style reference images must be 3 MB or smaller each.');
    const token = await getAuthTokenForRequest();
    const formData = new FormData();
    files.forEach(file => formData.append('images', file, file.name));
    return uploadFormDataWithProgress<MarketplaceStyleReference[]>(
      `${API_URL}/api/admin/style-references`,
      formData,
      token,
      onProgress,
      '/api/admin/style-references',
    );
  },
  deleteMarketplaceStyleReference: (referenceId: string) => request<void>(`/api/admin/style-references/${encodeURIComponent(referenceId)}`, { method: 'DELETE' }),
  initializeCollectionSlotPayment: () => request<{ authorizationUrl: string; reference: string }>('/api/collection-slots/initialize', {
    method: 'POST',
    cache: 'no-store',
  }),
  verifyCollectionSlotPayment: (reference: string) => request<{ purchasedSlots: number }>(`/api/collection-slots/verify?reference=${encodeURIComponent(reference)}`),
  getPromoPlans: () => request<AdminPromoPlan[]>('/api/promo-plans'),
  refreshPromoPlans: () => {
    publicReadCache.delete('/api/promo-plans');
    inFlightPublicReads.delete('/api/promo-plans');
    return performRequest<AdminPromoPlan[]>('/api/promo-plans', { cache: 'no-store' }, null, false);
  },
  savePromoPlans: (plans: AdminPromoPlan[]) => request<AdminPromoPlan[]>('/api/promo-plans', { method: 'PUT', body: JSON.stringify({ plans }) }),
  toggleFollow: (userId: string) => request<{ followers: string[]; isFollowing: boolean }>(`/api/users/${userId}/follow`, { method: 'POST' }),
  updateUserProfile: (userId: string, updates: Partial<User>) => request<User>(`/api/users/${userId}/profile`, { method: 'PUT', body: JSON.stringify(updates) }),
  addAdmin: (email: string) => request<User>('/api/admin/admins', { method: 'POST', body: JSON.stringify({ email }) }),
  removeAdmin: (userId: string) => request<void>(`/api/admin/admins/${userId}`, { method: 'DELETE' }),
  deleteSeller: (userId: string) => request<void>(`/api/admin/sellers/${userId}`, { method: 'DELETE' }),
  deleteMyAccount: () => request<void>('/api/profile', { method: 'DELETE' }),
  setUserBlocked: (userId: string, blocked: boolean, reason: string) => request<{ ok: boolean; blocked: boolean }>(`/api/admin/users/${userId}/block`, { method: 'POST', body: JSON.stringify({ blocked, reason }) }),
  adminAiCommand: (
    prompt: string,
    contextTargetId?: string,
    conversation?: Array<{ role: 'admin' | 'assistant'; text: string }>,
    memories?: string[],
  ) => ensureAdminAiRoutes().then(() => request<{
    kind: 'results' | 'message' | 'chat' | 'confirmation_required' | 'analytics' | 'listing_results';
    message: string;
    actionId?: string;
    navigationView?: string;
    target?: User;
    results?: User[];
    listingResults?: ClothPost[];
    metrics?: Record<string, number>;
  }>('/api/admin/ai/command', {
    method: 'POST',
    body: JSON.stringify({
      prompt,
      context: contextTargetId ? { targetId: contextTargetId } : undefined,
      conversation: conversation?.slice(-20),
      memories: memories?.slice(-200),
    }),
  })),
  adminAiConfirm: (actionId: string) => ensureAdminAiRoutes().then(() => request<{
    ok: boolean;
    message: string;
    target?: Pick<User, 'id' | 'name' | 'handle' | 'whatsappNumber' | 'phone'>;
    whatsappMessage?: string;
  }>('/api/admin/ai/confirm', { method: 'POST', body: JSON.stringify({ actionId }) })),
  getPosts: (search?: string) => request<ClothPost[]>(search ? `/api/posts?q=${encodeURIComponent(search)}` : '/api/posts'),
  assistantCommand: (prompt: string, conversation?: Array<{ role: 'user' | 'assistant'; text: string }>) => request<{
    kind: 'message' | 'results' | 'analytics';
    message: string;
    targetId?: string;
    results?: string[];
    metrics?: Array<{ label: string; value: number }>;
    suggestions?: string[];
  }>('/api/assistant/command', {
    method: 'POST',
    body: JSON.stringify({ prompt, conversation: conversation?.slice(-20) }),
  }),
  refreshPosts: () => {
    publicReadCache.delete('/api/posts');
    inFlightPublicReads.delete('/api/posts');
    return performRequest<ClothPost[]>('/api/posts', { cache: 'no-store' }, null, false);
  },
  getMarketplaceFeed: (query: MarketplaceFeedQuery) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    return request<MarketplaceFeedPage>(`/api/marketplace/feed?${params.toString()}`);
  },
  getMarketplaceFeatured: () => request<ClothPost[]>('/api/marketplace/featured'),
  downloadMarketplaceImage: async (listingId: string): Promise<Blob> => {
    const path = `/api/marketplace/listings/${encodeURIComponent(listingId)}/image-download`;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`${API_URL}${path}`, { credentials: 'omit', signal: controller.signal });
    } catch (error) {
      throw new Error(safeCustomerErrorMessage(error, "We couldn't download this image. Please try again."));
    } finally {
      window.clearTimeout(timeout);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(customerMessageForHttpError(response.status, body.error, path, body.code));
    }
    return response.blob();
  },
  getMarketplaceTrending: (query: MarketplaceTrendingQuery) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    return request<MarketplaceTrendingPage>(`/api/marketplace/trending?${params.toString()}`);
  },
  getMarketplaceReviews: (type: MarketplaceReviewType, targetId: string, cursor?: string) =>
    request<MarketplaceReviewsPage>(`/api/reviews/${type}/${encodeURIComponent(targetId)}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  getSellerReviewSummaries: (sellerIds: string[]) => request<Array<{
    sellerId: string;
    average: number;
    count: number;
    confidenceAdjustedRating: number | null;
  }>>('/api/sellers/review-summaries', {
    method: 'POST',
    body: JSON.stringify({ sellerIds }),
  }),
  submitMarketplaceReview: (type: MarketplaceReviewType, targetId: string, input: {
    rating: number;
    reviewText: string;
    categoryBreakdown?: Record<string, number>;
    contextListingId?: string;
    firsthandAttested: boolean;
  }) => request<MarketplaceReview>(`/api/reviews/${type}/${encodeURIComponent(targetId)}`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  respondToReview: (type: MarketplaceReviewType, reviewId: string, response: string) =>
    request<void>(`/api/reviews/${type}/${encodeURIComponent(reviewId)}/response`, {
      method: 'POST',
      body: JSON.stringify({ response }),
    }),
  toggleReviewHelpful: (type: MarketplaceReviewType, reviewId: string) =>
    request<{ helpfulCount: number; helpful: boolean }>(`/api/reviews/${type}/${encodeURIComponent(reviewId)}/helpful`, { method: 'POST' }),
  reportMarketplaceReview: (type: MarketplaceReviewType, reviewId: string, reason: string, details: string) =>
    request<void>(`/api/reviews/${type}/${encodeURIComponent(reviewId)}/reports`, {
      method: 'POST',
      body: JSON.stringify({ reason, details }),
    }),
  appealMarketplaceReview: (type: MarketplaceReviewType, reviewId: string, reason: string) =>
    request<void>(`/api/reviews/${type}/${encodeURIComponent(reviewId)}/appeals`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getReviewModerationQueue: () => request<MarketplaceReviewQueueItem[]>('/api/admin/reviews'),
  moderateMarketplaceReview: (type: MarketplaceReviewType, reviewId: string, decision: MarketplaceReviewModerationStatus, reason: string) =>
    request<void>(`/api/admin/reviews/${type}/${encodeURIComponent(reviewId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, reason }),
    }),
  resolveMarketplaceReviewAppeal: (appealId: string, decision: 'upheld' | 'overturned', reason: string) =>
    request<void>(`/api/admin/review-appeals/${encodeURIComponent(appealId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, reason }),
    }),
  resolveMarketplaceReviewReport: (reportId: string, decision: 'reviewed' | 'dismissed', reason: string) =>
    request<void>(`/api/admin/review-reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, reason }),
    }),
  getBlockedSellers: () => request<string[]>('/api/me/blocked-sellers'),
  setSellerBlocked: (sellerId: string, blocked: boolean) =>
    request<{ blocked: boolean }>(`/api/me/blocked-sellers/${encodeURIComponent(sellerId)}`, {
      method: 'PUT',
      body: JSON.stringify({ blocked }),
    }),
  getRecommendationPreferences: () =>
    request<{ preferences: RecommendationPreferences | null }>('/api/me/recommendation-preferences'),
  saveRecommendationPreferences: (preferences: RecommendationPreferences) =>
    request<{ ok: boolean }>('/api/me/recommendation-preferences', {
      method: 'PUT',
      body: JSON.stringify({ preferences }),
    }),
  resetRecommendationPreferences: () =>
    request<void>('/api/me/recommendation-preferences', { method: 'DELETE' }),
  setRecommendationFeedback: (
    listingId: string,
    interactionType: 'hide' | 'dismiss' | 'not_interested',
    active: boolean,
    reason = '',
  ) => request<{ ok: boolean; active: boolean }>(`/api/me/recommendation-feedback/${encodeURIComponent(listingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ interactionType, active, reason, sessionId: getMarketplaceSessionId() }),
  }),
  getMarketplaceAbuseFlags: () => request<MarketplaceAbuseFlag[]>('/api/admin/abuse-flags'),
  resolveMarketplaceAbuseFlag: (
    flagId: number,
    status: 'investigating' | 'resolved' | 'dismissed',
    reason: string,
  ) => request<void>(`/api/admin/abuse-flags/${flagId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, reason }),
  }),
  recordMarketplaceEvent: (
    listingId: string,
    eventType: MarketplaceTrendEventType,
    recommendation?: {
      feedName: 'for_you' | 'trending' | 'category' | 'search';
      rankedPosition: number;
      reasonCode?: string;
    },
  ) => {
    const body = JSON.stringify({ listingId, eventType, recommendation, sessionId: getMarketplaceSessionId() });
    return request<{ recorded: boolean }>('/api/marketplace/events', {
      method: 'POST',
      body,
      keepalive: eventType === 'IMPRESSION',
    });
  },
  recordSellerProfileVisit: (sellerId: string) => request<{ recorded: boolean }>('/api/marketplace/profile-visit', {
    method: 'POST',
    body: JSON.stringify({ sellerId }),
    keepalive: true,
  }),
  recordWhatsAppContact: (
    sellerId: string,
    source: 'listing' | 'seller_profile' | 'style_reference' | 'story_reply' | 'direct_message',
    listingId?: string,
  ) => request<{ recorded: boolean }>('/api/marketplace/whatsapp-contact', {
    method: 'POST',
    body: JSON.stringify({ sellerId, source, listingId }),
    keepalive: true,
  }),
  recordMarketplaceSearchEvent: (
    searchText: string,
    eventType: 'impression' | 'click' | 'save' | 'enquiry',
    listingId?: string,
    resultCount?: number,
  ) => request<void>('/api/marketplace/search-events', {
    method: 'POST',
    body: JSON.stringify({ searchText, eventType, listingId, resultCount, sessionId: getMarketplaceSessionId() }),
  }),
  getMyListings: () => request<ClothPost[]>('/api/listings/mine'),
  acknowledgeWarning: () => request<void>('/api/profile/warning/acknowledge', { method: 'POST' }),
  getAdminMarketplacePosts: () => request<ClothPost[]>('/api/admin/listings'),
  setMarketplaceListingFeatured: (listingId: string, featured: boolean, durationDays?: 7 | 14 | 30 | 90) =>
    request<void>(`/api/admin/listings/${encodeURIComponent(listingId)}/featured`, {
      method: 'PATCH',
      body: JSON.stringify({ featured, durationDays }),
    }),
  setAdminListingStatus: (listingId: string, action: 'suspend' | 'restore') =>
    request<void>(`/api/admin/listings/${encodeURIComponent(listingId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),
  getListingsForModeration: () => request<ClothPost[]>('/api/admin/listings/moderation'),
  getListingReports: () => request<ListingReport[]>('/api/admin/listing-reports'),
  updateListingReport: (reportId: string, status: 'reviewed' | 'dismissed', reason: string) => request<void>(`/api/admin/listing-reports/${reportId}`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
  saveProfile: (profile: Partial<User>) => request<User>('/api/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  createPost: (post: Omit<ClothPost, 'id' | 'likes' | 'saves' | 'createdAt'> & { intent?: 'draft' | 'publish' }) => request<ClothPost>('/api/posts', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(post),
  }),
  updateListing: (listingId: string, post: Partial<ClothPost> & { intent?: 'draft' | 'publish' }) => request<ClothPost>(`/api/posts/${listingId}`, {
    method: 'PUT',
    headers: post.intent === 'publish' ? { 'X-Idempotency-Key': crypto.randomUUID() } : undefined,
    body: JSON.stringify(post),
  }),
  setListingStatus: (listingId: string, action: 'publish' | 'pause' | 'archive' | 'sold_out') => request<ClothPost>(`/api/posts/${listingId}/status`, { method: 'PATCH', body: JSON.stringify({ action }) }),
  moderateListing: (listingId: string, decision: 'approve' | 'reject', reason?: string) => request<ClothPost>(`/api/admin/listings/${listingId}/moderation`, { method: 'PATCH', body: JSON.stringify({ decision, reason }) }),
  reportListing: (listingId: string, reason: string, details?: string) => request<{ ok: boolean }>(`/api/posts/${listingId}/report`, { method: 'POST', body: JSON.stringify({ reason, details }) }),
  uploadListingImage: async (file: Blob, fileName: string, onProgress?: (progress: number) => void): Promise<ListingImageAsset> => {
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) throw new Error('Post images must be 3 MB or smaller.');
    const token = await getAuthTokenForRequest();
    const formData = new FormData();
    formData.append('image', file, fileName.replace(/\.[^.]+$/, '') + '.jpg');
    formData.append('folder', 'posts');
    const asset = await uploadFormDataWithProgress<ListingImageAsset>(`${API_URL}/api/upload`, formData, token, onProgress);
    if (!asset.url || !asset.thumbnailUrl) throw new Error("We couldn't finish uploading your image. Please try again.");
    return asset;
  },
  deletePost: (postId: string) => request<void>(`/api/posts/${postId}`, { method: 'DELETE' }),
  discardListingImage: (asset: Pick<ListingImageAsset, 'url' | 'thumbnailUrl'>) =>
    request<{ ok: boolean }>('/api/uploads/listing-image', {
      method: 'DELETE',
      body: JSON.stringify(asset),
    }),
  toggleLike: (postId: string) => request<{ isLiked: boolean; likesCount: number }>(`/api/posts/${postId}/like`, { method: 'POST' }),
  toggleSave: (postId: string) => request<{ isSaved: boolean; savesCount: number }>(`/api/posts/${postId}/save`, { method: 'POST' }),
  recordDiscoveryEvent: (itemId: string, eventType: DiscoveryEventType, sessionId: string) => request<DiscoveryEvent>('/api/discovery-events', { method: 'POST', body: JSON.stringify({ itemId, eventType, sessionId }) }),
  getDiscoveryEvents: () => request<DiscoveryEvent[]>('/api/discovery-events'),
  getNotifications: () => request<AppNotification[]>('/api/notifications'),
  markNotificationsRead: () => request<void>('/api/notifications/read', { method: 'POST' }),
  getUnreadInboxCount: () => request<{ count: number }>('/api/inbox/unread-count'),
  getMessages: (cursor?: string) => request<{ items: DirectMessage[]; nextCursor: string | null }>(
    `/api/messages${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  ),
  registerPushToken: (token: string) => request<{ ok: boolean }>('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ token }) }),
  removePushToken: (token: string) => request<void>('/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({ token }) }),
  deleteMessage: (messageId: string) => request<void>(`/api/admin/messages/${messageId}`, { method: 'DELETE' }),
  sendBroadcast: (broadcast: Pick<BroadcastMessage, 'sender' | 'target' | 'title' | 'body'>) => request<BroadcastMessage>('/api/admin/broadcast', { method: 'POST', body: JSON.stringify(broadcast) }),
  markMessagesRead: () => request<void>('/api/messages/read', { method: 'POST' }),
  sendMessage: (message: Pick<DirectMessage, 'recipientId' | 'postId' | 'postTitle' | 'content'>) => request<DirectMessage>('/api/messages', { method: 'POST', body: JSON.stringify(message) }),
  createFabricRequest: (requestData: Omit<FabricRequest, 'id' | 'status' | 'createdAt' | 'updatedAt'>) => request<FabricRequest>('/api/fabric-requests', { method: 'POST', body: JSON.stringify(requestData) }),
  getFabricRequests: () => request<FabricRequest[]>('/api/fabric-requests'),
  updateFabricRequestStatus: (requestId: string, status: FabricRequest['status']) => request<FabricRequest>(`/api/fabric-requests/${requestId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
};
