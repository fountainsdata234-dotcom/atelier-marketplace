import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { fulfillCollectionSlotPayment } from './collectionSlotFulfillment.js';
import { fulfillPostSlotPayment } from './postSlotFulfillment.js';
import { getMessaging } from 'firebase-admin/messaging';
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type { Transaction } from 'firebase-admin/firestore';
import multer from 'multer';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';
import { cloudinary, cloudinaryConfigured, deleteCloudinaryUserMedia, getSocialPreviewImage, isOwnedCloudinaryImageUrl } from './cloudinaryMedia.js';
import { listLocationCountries, listLocationCurrencies, listLocationRegions, resolveMapLocation, searchLocationCities } from './locationData.js';
import { adminAuth, firebaseAdminEnabled, firestore } from './firebaseAdmin.js';
import type { UserLocation, UserRole } from '../src/types.js';
import { parseMarketplaceSearch } from '../src/utils/marketplaceSearch.js';
import {
  buildProductStructuredData,
  buildProfilePageStructuredData,
  buildPublicSitemapEntries,
  renderSitemap,
} from './seo.js';
import { getHandleSlug, matchesReservedPublicIdentity, replaceSellerNameInTitle } from '../src/utils/profile.js';
import {
  buildPublicLuminaContext,
  buildPublicLuminaPromptContent,
  PUBLIC_LUMINA_SYSTEM_INSTRUCTION,
  type LuminaConversationMessage,
  type PublicLuminaContext,
} from '../src/utils/publicLuminaContext.js';
import {
  buildCollectionImageSitemap,
  getCollectionIndexingReadiness,
  getPublicCollectionImageUrls,
} from '../src/utils/collectionIndexing.js';
import {
  calculateMerchantListingUsage,
  calculatePaystackCheckoutBreakdown,
  FREE_POST_SLOTS,
  PROMOTION_PLANS,
} from '../src/utils/monetization.js';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_STORY_IMAGE_UPLOAD_BYTES,
  MAX_STORY_VIDEO_UPLOAD_BYTES,
} from '../src/utils/mediaLimits.js';
import {
  createAdminActivityLog,
  createBroadcast,
  createDiscoveryEvent,
  createFabricRequest,
  createMessage,
  createNotifications,
  deleteSellerCollection,
  createListingReport,
  deleteInboxRecordsOlderThan,
  deleteUserUploads,
  deleteMessage,
  getAdminMarketplacePosts,
  getListingsForModeration,
  getListingReports,
  getDiscoveryEvents,
  getFabricRequests,
  getMessages,
  getUnreadInboxCount,
  getNotifications,
  getPost,
  getPostInteractions,
  getPosts,
  getMarketplacePostsPage,
  getMarketplaceFeaturedPosts,
  getMarketplaceTrendingPage,
  getSellerListingViewCounts,
  getMarketplaceViewerInteractions,
  getMarketplaceReviewSummaries,
  getMarketplaceReviews,
  getSellerReviewSummaries,
  submitMarketplaceReview,
  getReviewModerationQueue,
  moderateMarketplaceReview,
  publishMarketplaceReview,
  respondToMarketplaceReview,
  toggleReviewHelpful,
  reportMarketplaceReview,
  createMarketplaceReviewAppeal,
  resolveMarketplaceReviewAppeal,
  updateReviewReport,
  consumeMarketplaceAbuseLimit,
  getMarketplaceBlockedSellerIds,
  getMarketplaceUserPreferences,
  resetMarketplacePersonalization,
  saveMarketplaceUserPreferences,
  setMarketplaceRecommendationFeedback,
  recordMarketplaceRecommendationImpression,
  isMissingRpcFunction,
  setMarketplaceUserBlock,
  setMarketplaceAccountBlock,
  getMarketplaceAbuseFlags,
  getPushTokenOwner,
  resolveMarketplaceAbuseFlag,
  setMarketplaceListingFeatured,
  recordMarketplaceEngagementEvent,
  recordMarketplaceSearchAuditEvent,
  refreshMarketplaceTrends,
  type MarketplaceEngagementEventType,
  type MarketplaceTrendCategory,
  type MarketplaceCursor,
  getSellerListings,
  getProfile,
  getProfileByEmail,
  getAdminActivityLogPage,
  deleteAdminActivityLogEntries,
  deleteAdminActivityLogRange,
  getPromoPlans,
  getPromoPlansData,
  getSellerCollections,
  getAllSellerCollections,
  listMarketplaceStyleReferences,
  getMarketplaceStyleReference,
  createMarketplaceStyleReferences,
  deleteMarketplaceStyleReference,
  getMarketplaceStyleReferenceStoragePath,
  getListingMediaPublicIds,
  removeUserFromFollowers,
  getUsers,
  getSeoIndexRecords,
  findNearbySellers,
  listProfiles,
  markMessagesRead,
  markNotificationsRead,
  removePushToken,
  recordListingChange,
  renameSellerListingTitles,
  pruneAdminActivityLog,
  savePromoPlans,
  toggleFollow,
  savePushToken,
  supabaseDataEnabled,
  toggleLike,
  toggleSave,
  softDeleteListing,
  updateListing,
  updateListingReport,
  updateFabricRequest,
  updateAuthorPromotion,
  uploadImage,
  deleteUpload,
  deleteUnreferencedListingMedia,
  updateProfile,
  upsertProfile,
  listActiveStories,
  deleteStory,
  listExpiredStories,
  deleteExpiredStoriesByIds,
  recordStoryView,
  toggleStoryLike,
  getStoryCounts,
  type ProfileRecord,
} from './supabaseData.js';
import {
  matchesAdminActivityQuery,
  sanitizeActivitySearch,
  type AdminActivityCategory,
} from '../src/utils/adminActivityLog.js';

const app = express();
const port = Number(process.env.PORT || 8787);
const gemini = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
app.disable('x-powered-by');
if (!supabaseDataEnabled) {
  throw new Error('Supabase server credentials are required to start the Atelier API.');
}
const configuredOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
const allowedOrigins = new Set([
  ...configuredOrigins,
  'https://fabsattire.vercel.app',
  'https://fabsattire.com',
  'https://www.fabsattire.com',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://192.168.186.15:3001',
]);

const bossIdentity = {
  name: process.env.BOSS_NAME?.trim() || 'Fountainsdata',
  email: process.env.BOSS_EMAIL?.trim() || 'fountainsdata234@gmail.com',
  phone: process.env.BOSS_PHONE?.trim() || 'Phone not published in environment config',
};

const reservedIdentityPattern = /(^|[\s_.-])(admin|administrator|owner|site owner|boss|super admin|super administrator|oba)([\s_.-]|$)/i;
const normalizeReservedIdentity = (value: string) => value.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
let activeAdminIdentityValues: string[] = [];
let activeAdminIdentityCacheExpiresAt = 0;
const ACTIVE_ADMIN_IDENTITY_CACHE_MS = 30_000;

async function refreshActiveAdminIdentityValues(force = false): Promise<string[]> {
  if (!force && Date.now() < activeAdminIdentityCacheExpiresAt) return activeAdminIdentityValues;

  const profiles = supabaseDataEnabled
    ? await listProfiles()
    : (await firestore.collection('profiles').where('role', '==', 'admin').get()).docs.map(doc => doc.data());
  activeAdminIdentityValues = [
    bossIdentity.name,
    bossIdentity.email.split('@')[0],
    ...profiles
      .filter(profile => profile.role === 'admin')
      .flatMap(profile => [profile.name, profile.handle, profile.shopName, profile.shop_name])
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
  ];
  activeAdminIdentityCacheExpiresAt = Date.now() + ACTIVE_ADMIN_IDENTITY_CACHE_MS;
  return activeAdminIdentityValues;
}

function isReservedPublicIdentity(value: string, includeOwnerIdentity = false) {
  if (!value.trim()) return false;
  const normalized = normalizeReservedIdentity(value);
  if (reservedIdentityPattern.test(value) || ['admin', 'administrator', 'owner', 'siteowner', 'boss', 'superadmin', 'superadministrator', 'oba'].includes(normalized.replace(/\s+/g, ''))) return true;
  if (!includeOwnerIdentity) return false;
  return matchesReservedPublicIdentity(value, [bossIdentity.name, bossIdentity.email.split('@')[0], ...activeAdminIdentityValues]);
}

function isPublicProfileVisible(profile: Record<string, unknown>) {
  if (profile.is_blocked === true || profile.isBlocked === true) return false;
  if (profile.role === 'admin') return true;
  return !['name', 'handle', 'shop_name', 'shopName'].some(field =>
    isReservedPublicIdentity(String(profile[field] || ''), true));
}

function getCollectionImageUrls(collection: Record<string, unknown>): string[] {
  const imageUrls = collection.imageUrls || collection.image_urls;
  return Array.isArray(imageUrls)
    ? imageUrls.filter((imageUrl): imageUrl is string => typeof imageUrl === 'string')
    : [];
}

function getCollectionSitemapEntry(
  collection: Record<string, unknown>,
  seller: Record<string, unknown>,
): {
  id: string;
  handle: string;
  title: string;
  description: string;
  imageUrls: string[];
  createdAt?: string;
} | null {
  const role = seller.role;
  const handle = getHandleSlug(String(seller.handle || ''));
  const title = listingText(collection.title, 120);
  const description = listingText(collection.description, 1000);
  const imageUrls = getCollectionImageUrls(collection);
  const readiness = getCollectionIndexingReadiness({ title, description, imageUrls }, isPublicProfileVisible(seller));
  if ((role !== 'tailor' && role !== 'fabric_seller') || !handle || !readiness.isIndexable) return null;

  const createdAt = collection.createdAt || collection.created_at;
  return {
    id: String(collection.id || ''),
    handle,
    title,
    description,
    imageUrls,
    ...(typeof createdAt === 'string' ? { createdAt } : {}),
  };
}

async function findPublicSellerCollection(handle: string, collectionId: string) {
  const requestedHandle = getHandleSlug(handle);
  await refreshActiveAdminIdentityValues();
  const profiles: Array<Record<string, unknown>> = supabaseDataEnabled
    ? await getUsers() as Array<Record<string, unknown>>
    : (await firestore.collection('profiles').get()).docs.map(doc => ({ id: doc.id, ...doc.data() }) as Record<string, unknown>);
  const seller = profiles.find(profile => (
    getHandleSlug(String(profile.handle || '')) === requestedHandle
    && (profile.role === 'tailor' || profile.role === 'fabric_seller')
    && isPublicProfileVisible(profile as Record<string, unknown>)
  )) as Record<string, unknown> | undefined;
  if (!seller) return null;

  const sellerId = String(seller.id || '');
  if (!sellerId) return null;
  const collections: Array<Record<string, unknown>> = supabaseDataEnabled
    ? (await getSellerCollections(sellerId)).map(collection => snakeToCamel(collection) as Record<string, unknown>)
    : (await firestore.collection('profiles').doc(sellerId).collection('sellerCollections').get()).docs
      .map(doc => ({ id: doc.id, ...doc.data() }) as Record<string, unknown>);
  const collection = collections.find(item => String(item.id || '') === collectionId);
  if (!collection) return null;

  return { collection, seller };
}

async function getGoogleReadyCollectionSitemapEntries() {
  const maxUrls = 50_000;
  await refreshActiveAdminIdentityValues();

  if (supabaseDataEnabled) {
    const collections = await getAllSellerCollections(maxUrls);
    return collections.flatMap(rawCollection => {
      const collection = snakeToCamel(rawCollection) as Record<string, unknown>;
      const seller = collection.seller as Record<string, unknown> | undefined;
      if (!seller) return [];
      const entry = getCollectionSitemapEntry(collection, seller);
      return entry ? [entry] : [];
    });
  }

  const profiles = await firestore.collection('profiles').get();
  const publicProfiles = new Map(profiles.docs.map(doc => [doc.id, { id: doc.id, ...doc.data() }]));
  const entries: NonNullable<ReturnType<typeof getCollectionSitemapEntry>>[] = [];
  const pageSize = 1_000;
  let cursor: QueryDocumentSnapshot | undefined;
  let scannedCollections = 0;

  while (scannedCollections < maxUrls) {
    const limit = Math.min(pageSize, maxUrls - scannedCollections);
    let query = firestore.collectionGroup('sellerCollections')
      .orderBy('createdAt', 'desc')
      .limit(limit);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    if (snapshot.empty) break;
    scannedCollections += snapshot.docs.length;

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const sellerId = doc.ref.parent.parent?.id || String(data.sellerId || '');
      const seller = publicProfiles.get(sellerId);
      if (!seller) continue;
      const entry = getCollectionSitemapEntry({ id: doc.id, ...data }, seller);
      if (entry) entries.push(entry);
    }

    cursor = snapshot.docs[snapshot.docs.length - 1];
    if (snapshot.docs.length < limit) break;
  }

  return entries;
}

function getPublicAuthorName(profile: Record<string, unknown>, fallback = 'Atelier Member') {
  if (profile.role === 'admin') return String(profile.name || fallback);
  if (!isPublicProfileVisible(profile)) return fallback;
  return String(profile.shop_name || profile.shopName || profile.name || fallback);
}

const geminiUsageTracker = {
  usedTokens: 0,
  limitTokens: Number(process.env.GEMINI_TOKEN_LIMIT || process.env.GEMINI_MONTHLY_TOKEN_LIMIT || 1_000_000),
};

const estimateTokenCount = (value: string) => Math.max(1, Math.ceil((value || '').length / 4));

const generateLuminaMessage = async (
  prompt: string,
  publicContext: PublicLuminaContext,
  conversation: LuminaConversationMessage[] = [],
) => {
  if (!gemini) {
    throw new Error('Lumina is not connected to Gemini on the server.');
  }

  const response = await gemini.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
    contents: buildPublicLuminaPromptContent(prompt, publicContext, conversation),
    config: {
      systemInstruction: PUBLIC_LUMINA_SYSTEM_INSTRUCTION,
      temperature: 0.7,
      maxOutputTokens: 700,
    },
  });
  const promptTokens = estimateTokenCount(prompt)
    + estimateTokenCount(JSON.stringify(publicContext))
    + estimateTokenCount(conversation.map(message => message.text).join('\n'));
  geminiUsageTracker.usedTokens += promptTokens;
  const message = response.text?.trim();
  if (!message) throw new Error('Gemini returned an empty Lumina response.');
  return message;
};

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled API promise rejection; server kept alive.', reason);
});

function isLocalNetworkOrigin(origin: string) {
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname === '0.0.0.0'
      || hostname.startsWith('192.168.')
      || hostname.startsWith('10.')
      || /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname);
  } catch {
    return false;
  }
}

const MAX_UPLOAD_BYTES = Math.max(MAX_IMAGE_UPLOAD_BYTES, MAX_STORY_IMAGE_UPLOAD_BYTES, MAX_STORY_VIDEO_UPLOAD_BYTES);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const IMAGE_SIGNATURES = [
  { mime: 'image/jpeg', check: (buffer: Buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  { mime: 'image/png', check: (buffer: Buffer) => buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a },
  { mime: 'image/gif', check: (buffer: Buffer) => buffer.length >= 6 && (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a') },
  { mime: 'image/webp', check: (buffer: Buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
  { mime: 'image/heic', check: (buffer: Buffer) => isFtypBrand(buffer, ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']) },
  { mime: 'image/heif', check: (buffer: Buffer) => isFtypBrand(buffer, ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']) },
] as const;

function isFtypBrand(buffer: Buffer, brands: string[]) {
  if (buffer.length < 12 || buffer.toString('ascii', 4, 8) !== 'ftyp') return false;
  const major = buffer.toString('ascii', 8, 12).toLowerCase();
  if (brands.includes(major)) return true;
  for (let offset = 16; offset + 4 <= Math.min(buffer.length, 64); offset += 4) {
    const brand = buffer.toString('ascii', offset, offset + 4).toLowerCase();
    if (brands.includes(brand)) return true;
  }
  return false;
}

function detectImageMime(buffer: Buffer) {
  return IMAGE_SIGNATURES.find(signature => signature.check(buffer))?.mime ?? null;
}

function detectVideoMime(buffer: Buffer) {
  if (buffer.length < 12) return null;
  if (buffer.toString('ascii', 4, 8) === 'ftyp') {
    const major = buffer.toString('ascii', 8, 12).toLowerCase();
    const brands: string[] = [major];
    for (let offset = 16; offset + 4 <= Math.min(buffer.length, 64); offset += 4) {
      brands.push(buffer.toString('ascii', offset, offset + 4).toLowerCase());
    }
    if (brands.some(brand => brand === 'qt  ' || brand === 'qt')) return 'video/quicktime';
    if (brands.some(brand => ['isom', 'iso2', 'mp41', 'mp42', 'm4v ', 'avc1'].includes(brand))) return 'video/mp4';
  }
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'video/webm';
  }
  return null;
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOrigins.has(origin)
      || (process.env.NODE_ENV !== 'production' && isLocalNetworkOrigin(origin))) {
      callback(null, true);
      return;
    }

    callback(null, false);
  },
  credentials: true,
}));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const PAYSTACK_PLANS = PROMOTION_PLANS;

function paystackSupabase() {
  return supabaseDataEnabled
    ? createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
    : null;
}

async function getAuthorPromotionState(userId: string) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required to check promotion status.');
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('is_promoted,promotion_expires_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!profile) throw new Error('Promotion owner profile could not be loaded.');
  const rawExpiry = profile.promotion_expires_at;
  const expiresAt = typeof rawExpiry === 'string' ? rawExpiry : undefined;
  const expiryTime = rawExpiry == null
    ? null
    : typeof rawExpiry === 'string'
      ? new Date(rawExpiry).getTime()
      : Number.NaN;
  return {
    isPromoted: profile.is_promoted === true
      && (expiryTime === null || (Number.isFinite(expiryTime) && expiryTime > Date.now())),
    expiresAt,
  };
}

async function getPostSlotUsage(userId: string) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for post slot usage.');
  const [profile, postCount] = await Promise.all([
    readProfile(userId),
    supabase.from('posts').select('id', { count: 'exact', head: true })
      .eq('author_id', userId)
      .is('deleted_at', null),
  ]);
  if (postCount.error) throw postCount.error;
  const purchasedSlots = Math.max(0, Number(profile?.postSlotsPurchased || 0));
  const used = Math.max(0, postCount.count || 0);
  const limit = FREE_POST_SLOTS + purchasedSlots;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    freeSlots: FREE_POST_SLOTS,
    purchasedSlots,
  };
}

function getIdempotencyKey(req: AuthenticatedRequest, prefix: string) {
  const supplied = String(req.header('x-idempotency-key') || '').trim().slice(0, 120);
  return supplied ? `${prefix}:${supplied}` : `${prefix}:${randomUUID()}`;
}

function merchantCreditErrorStatus(error: unknown) {
  if (!error || typeof error !== 'object') return 503;
  const details = error as { code?: unknown; message?: unknown; details?: unknown };
  const text = `${String(details.message || '')} ${String(details.details || '')}`.toLowerCase();
  if (details.code === 'P0001' || text.includes('insufficient merchant credits')) return 409;
  if (details.code === '22023' || details.code === '42501' || details.code === 'P0002') return 400;
  return 503;
}

function decodeCreditHistoryCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (
      typeof parsed.createdAt !== 'string'
      || !Number.isFinite(new Date(parsed.createdAt).getTime())
      || typeof parsed.id !== 'string'
      || !isUuid(parsed.id)
    ) return null;
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

async function getMerchantCreditSnapshot(userId: string, historyCursor?: string) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for merchant credits.');
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id,name,phone,shop_name,bio,handle,avatar_url,location,followers')
    .eq('id', userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error('Merchant profile could not be loaded.');

  const [approvedPosts, publishedPosts, sellerPosts, packages, missions, claims, wallet, bonusLots, actionCosts] = await Promise.all([
    supabase.from('posts').select('id', { count: 'exact', head: true })
      .eq('author_id', userId).eq('status', 'published').eq('moderation_status', 'approved').is('deleted_at', null),
    supabase.from('posts').select('id', { count: 'exact', head: true })
      .eq('author_id', userId).eq('status', 'published').is('deleted_at', null),
    supabase.from('posts').select('id').eq('author_id', userId).is('deleted_at', null),
    supabase.from('merchant_credit_packages').select('*').eq('active', true).order('sort_order'),
    supabase.from('merchant_credit_missions').select('*').eq('active', true).order('mission_key'),
    supabase.from('merchant_credit_mission_claims').select('mission_key').eq('user_id', userId),
    supabase.from('merchant_credit_wallets').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('merchant_credit_bonus_lots').select('remaining_credits')
      .eq('user_id', userId).gt('expires_at', new Date().toISOString()).gt('remaining_credits', 0),
    supabase.from('merchant_credit_action_costs').select('action,credits,active')
      .in('action', ['product_publication', 'collection_creation', 'story_creation']),
  ]);
  for (const result of [approvedPosts, publishedPosts, sellerPosts, packages, missions, claims, wallet, bonusLots, actionCosts]) {
    if (result.error) throw result.error;
  }

  const decodedCursor = historyCursor ? decodeCreditHistoryCursor(historyCursor) : null;
  if (historyCursor && !decodedCursor) {
    throw new Error('Invalid wallet history cursor.');
  }
  let historyQuery = supabase.from('merchant_credit_ledger')
    .select('id,action,purchased_delta,bonus_delta,audit_data,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(51);
  if (decodedCursor) {
    historyQuery = historyQuery.or(
      `created_at.lt.${decodedCursor.createdAt},and(created_at.eq.${decodedCursor.createdAt},id.lt.${decodedCursor.id})`,
    );
  }
  const history = await historyQuery;
  if (history.error) throw history.error;
  const historyRows = (history.data || []).slice(0, 50);
  const historyNextCursor = history.data && history.data.length > 50
    ? Buffer.from(JSON.stringify({
      createdAt: String(historyRows[historyRows.length - 1].created_at),
      id: String(historyRows[historyRows.length - 1].id),
    })).toString('base64url')
    : null;

  const approvedCount = approvedPosts.count || 0;
  const publishedCount = publishedPosts.count || 0;
  const postIds = (sellerPosts.data || []).map(item => String(item.id));
  const savesResult = postIds.length
    ? await supabase.from('post_saves').select('post_id', { count: 'exact', head: true }).in('post_id', postIds)
    : { count: 0, error: null };
  if (savesResult.error) throw savesResult.error;

  const location = profile.location && typeof profile.location === 'object'
    ? profile.location as Record<string, unknown>
    : {};
  const progressValues: Array<[string, number]> = [
    ['profile_completion', [
      profile.name,
      profile.phone,
      profile.shop_name,
      profile.bio,
      profile.handle,
      profile.avatar_url,
      location.state,
      location.city,
    ].every(value => typeof value === 'string' && value.trim().length > 0) ? 1 : 0],
    ['five_approved_products', approvedCount],
    ['twenty_genuine_followers', Array.isArray(profile.followers) ? profile.followers.length : 0],
    ['ten_genuine_saves', savesResult.count || 0],
    ['portfolio_quality', approvedCount >= 3 && Boolean(profile.bio && profile.avatar_url && profile.handle) ? 1 : 0],
    ['verification', location.verification_status === 'seller_confirmed' ? 1 : 0],
  ];
  const progressWrites = await Promise.all(progressValues.map(([missionKey, progressValue]) =>
    supabase.rpc('record_merchant_mission_progress', {
      p_user_id: userId,
      p_mission_key: missionKey,
      p_progress_value: progressValue,
    })
  ));
  const progressWriteError = progressWrites.find(result => result.error)?.error;
  if (progressWriteError) throw progressWriteError;

  const [progress, refreshedClaims] = await Promise.all([
    supabase.from('merchant_credit_mission_progress').select('*').eq('user_id', userId),
    supabase.from('merchant_credit_mission_claims').select('mission_key').eq('user_id', userId),
  ]);
  if (progress.error) throw progress.error;
  if (refreshedClaims.error) throw refreshedClaims.error;

  const purchasedCredits = Number(wallet.data?.purchased_credits || 0);
  const bonusCredits = (bonusLots.data || []).reduce(
    (total, lot) => total + Number(lot.remaining_credits || 0),
    0,
  );
  const getActiveCreditCost = (action: string) => {
    const row = (actionCosts.data || []).find(item => item.action === action);
    const cost = Number(row?.credits);
    return row?.active === true && Number.isSafeInteger(cost) && cost > 0 ? cost : null;
  };
  const creditCosts = {
    productPublication: getActiveCreditCost('product_publication'),
    collectionCreation: getActiveCreditCost('collection_creation'),
    storyCreation: getActiveCreditCost('story_creation'),
  };
  const creditsPerListing = creditCosts.productPublication;
  const listingUsage = calculateMerchantListingUsage(
    publishedCount,
    purchasedCredits + bonusCredits,
    creditsPerListing,
  );
  const claimedKeys = new Set((refreshedClaims.data || []).map(item => String(item.mission_key)));
  const progressByMission = new Map((progress.data || []).map(item => [String(item.mission_key), item]));
  const descriptions: Record<string, string> = {
    welcome_credits: '30 welcome bonus credits',
    credit_purchase: 'Credit package purchased',
    legacy_post_slots: 'Legacy post slots converted',
    legacy_collection_slots: 'Legacy collection slots converted',
    mission_reward: 'Mission reward',
    admin_bonus_grant: 'Bonus credits awarded',
    product_post_create: 'Product publication',
    product_draft_publish: 'Draft publication',
    collection_creation: 'Collection creation',
    story_creation: 'Story creation',
  };

  return {
    listingUsage,
    creditCosts,
    wallet: {
      purchasedCredits,
      bonusCredits,
      totalCredits: purchasedCredits + bonusCredits,
    },
    packages: (packages.data || []).map(item => {
      const netAmountKobo = Number(item.price_kobo);
      const breakdown = calculatePaystackCheckoutBreakdown(netAmountKobo);
      return {
        id: String(item.package_key),
        name: String(item.display_name),
        priceNgn: netAmountKobo / 100,
        ...(breakdown ? {
          feeNgn: breakdown.feeKobo / 100,
          chargeAmountNgn: breakdown.chargeAmountKobo / 100,
        } : {}),
        credits: Number(item.credits),
        label: item.recommended ? 'Recommended' : item.best_value ? 'Best value' : undefined,
        isActive: item.active === true,
      };
    }),
    history: historyRows.map(item => {
      const action = String(item.action);
      const credits = Number(item.purchased_delta || 0) + Number(item.bonus_delta || 0);
      return {
        id: String(item.id),
        action,
        credits,
        createdAt: String(item.created_at),
        description: descriptions[action] || action.replace(/_/g, ' '),
      };
    }),
    historyNextCursor,
    missions: (missions.data || []).map(item => {
      const missionKey = String(item.mission_key);
      const missionProgress = progressByMission.get(missionKey);
      const value = Number(missionProgress?.progress_value || 0);
      const target = Number(item.target_value);
      const claimed = claimedKeys.has(missionKey);
      return {
        id: missionKey,
        name: String(item.title),
        description: String(item.description),
        rewardCredits: Number(item.reward_credits),
        progress: Math.min(value, target),
        target,
        status: claimed ? 'claimed' : value >= target ? 'claimable' : 'in_progress',
      };
    }),
  };
}

function getPaystackCallbackUrl(tab?: string) {
  const callbackUrl = new URL(process.env.PAYSTACK_CALLBACK_URL || 'https://www.fabsattire.com/premium/verify');
  if (tab === 'posts') {
    callbackUrl.pathname = '/premium/verify';
    callbackUrl.searchParams.set('tab', 'posts');
  } else if (tab === 'credits') {
    callbackUrl.pathname = '/premium/verify';
    callbackUrl.searchParams.set('tab', 'credits');
  }
  return callbackUrl.toString();
}

async function reconcilePromotionExpiry() {
  const supabase = paystackSupabase();
  if (!supabase) return;
  const now = new Date();
  const inThreeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const { data: expiredProfiles, error: expiredError } = await supabase
    .from('profiles')
    .select('id')
    .eq('is_promoted', true)
    .not('promotion_expires_at', 'is', null)
    .lte('promotion_expires_at', now.toISOString());
  if (expiredError) throw expiredError;
  for (const profile of expiredProfiles || []) {
    await supabase.from('profiles').update({ is_promoted: false, updated_at: now.toISOString() }).eq('id', profile.id);
    await supabase.from('posts').update({ is_promoted: false, updated_at: now.toISOString() }).eq('author_id', profile.id);
  }

  const { data: upcomingProfiles, error: upcomingError } = await supabase
    .from('profiles')
    .select('id,name,shop_name,promotion_expires_at')
    .eq('is_promoted', true)
    .gt('promotion_expires_at', now.toISOString())
    .lte('promotion_expires_at', inThreeDays.toISOString());
  if (upcomingError) throw upcomingError;

  for (const profile of upcomingProfiles || []) {
    const expiresAt = new Date(String(profile.promotion_expires_at));
    const hoursRemaining = (expiresAt.getTime() - now.getTime()) / (60 * 60 * 1000);
    let reminder: string;
    if (hoursRemaining <= 24) reminder = '1-day promotion expiry reminder';
    else if (hoursRemaining <= 72 && hoursRemaining > 48) reminder = '3-day promotion expiry reminder';
    else continue;
    const title = `${reminder}: ${expiresAt.toISOString().slice(0, 10)}`;
    const { data: existing } = await supabase.from('notifications').select('id').eq('user_id', profile.id).eq('title', title).limit(1);
    if (existing?.length) continue;
    await supabase.from('notifications').insert({
      user_id: profile.id,
      title,
      body: `Your promotion expires ${expiresAt.toLocaleString()}. Renew before then to keep your promoted tag and priority visibility.`,
      type: 'system',
      action_url: '/dashboard?tab=plans',
    });
  }
}

async function activatePaystackPayment(reference: string, paymentData?: Record<string, unknown>) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for premium payments.');

  const { data: payment, error } = await supabase
    .from('premium_payments')
    .select('user_id,plan_id,amount,charge_amount,fee_amount,currency,status')
    .eq('reference', reference)
    .maybeSingle();
  if (error) throw error;
  if (!payment || payment.status === 'refunded') return null;

  const plan = PAYSTACK_PLANS[payment.plan_id as keyof typeof PAYSTACK_PLANS];
  if (!plan) throw new Error('Unknown premium plan.');
  const { data: expiresAt, error: activationError } = await supabase.rpc('activate_premium_payment', {
    p_reference: reference,
    p_duration_days: plan.durationDays,
    p_provider_data: paymentData || {},
  });
  if (activationError) throw activationError;
  if (typeof expiresAt !== 'string') return null;

  const currentPromotion = await getAuthorPromotionState(payment.user_id);
  await updateAuthorPromotion(payment.user_id, currentPromotion.isPromoted);
  if (payment.status !== 'successful') {
    await recordSiteActivity({
      eventType: 'premium_payment_successful',
      summary: 'Merchant premium promotion payment was successfully activated.',
      actorId: String(payment.user_id),
      metadata: {
        planId: String(payment.plan_id),
        amount: Number(payment.charge_amount ?? payment.amount),
        netAmount: Number(payment.amount),
        feeAmount: Number(payment.fee_amount ?? 0),
        currency: String(payment.currency || 'NGN'),
      },
    });
  }
  return { ...payment, expires_at: currentPromotion.expiresAt, is_promoted: currentPromotion.isPromoted };
}

async function activatePostSlotPayment(reference: string, providerData: Record<string, unknown> = {}) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for post slot fulfillment.');
  const { data: payment, error } = await supabase.from('post_slot_payments')
    .select('user_id,quantity,amount,currency,status')
    .eq('reference', reference)
    .maybeSingle();
  if (error) throw error;
  if (!payment) return null;

  const purchasedSlots = await fulfillPostSlotPayment(
    (functionName, args) => supabase.rpc(functionName, args),
    reference,
    providerData,
  );
  if (payment.status !== 'successful') {
    try {
      await recordSiteActivity({
        eventType: 'post_slots_payment_successful',
        summary: 'Merchant post-slot payment was successfully activated.',
        actorId: String(payment.user_id),
        metadata: {
          amount: Number(payment.amount),
          currency: String(payment.currency || 'NGN'),
          quantity: Number(payment.quantity),
          purchasedSlots,
        },
      });
    } catch (activityError) {
      console.error('Post slots were activated but their activity event could not be recorded.', activityError);
    }
  }
  return { purchasedSlots, quantity: Number(payment.quantity) };
}

app.post('/api/paystack/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) {
    res.status(503).json({ error: 'Paystack is not configured.' });
    return;
  }
  const signature = String(req.headers['x-paystack-signature'] || '');
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body));
  const expected = createHmac('sha512', secret).update(rawBody).digest('hex');
  if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    res.status(401).send('Invalid signature');
    return;
  }

  let event: { event?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).send('Invalid JSON');
    return;
  }
  if (event.event === 'charge.success') {
    const reference = String(event.data?.reference || '');
    const amount = Number(event.data?.amount);
    const currency = String(event.data?.currency || '').toUpperCase();
    const supabase = paystackSupabase();
    if (!supabase) {
      res.status(503).json({ error: 'Payment records are temporarily unavailable.' });
      return;
    }
    const isSuccessfulCharge = String(event.data?.status || '').toLowerCase() === 'success';
    const { data: payment } = await supabase.from('premium_payments').select('*').eq('reference', reference).maybeSingle();
    if (
      payment
      && (payment.charge_amount ?? payment.amount) === amount
      && payment.currency === currency
      && isSuccessfulCharge
    ) {
      try {
        await activatePaystackPayment(reference, event.data);
      } catch (error) {
        console.error('Paystack premium webhook fulfillment failed; the provider will retry.', {
          reference,
          error,
        });
        res.status(500).json({ error: 'Premium plan fulfillment could not be completed.' });
        return;
      }
    }
    if (reference.startsWith('FABS-SLOT-')) {
      const { data: slotPayment } = await supabase.from('collection_slot_payments').select('*').eq('reference', reference).maybeSingle();
      if (slotPayment && slotPayment.amount === amount && slotPayment.currency === currency && isSuccessfulCharge) {
        await activateCollectionSlot(reference, event.data || {});
      }
    }
    if (reference.startsWith('FABS-POST-SLOT-')) {
      const { data: slotPayment } = await supabase.from('post_slot_payments').select('*').eq('reference', reference).maybeSingle();
      if (slotPayment && slotPayment.amount === amount && slotPayment.currency === currency && isSuccessfulCharge) {
        await activatePostSlotPayment(reference, event.data || {});
      }
    }
    if (reference.startsWith('FABS-CREDITS-')) {
      const { data: creditPayment } = await supabase.from('merchant_credit_purchases')
        .select('amount_kobo,charge_amount_kobo,currency,status')
        .eq('reference', reference)
        .maybeSingle();
      if (
        creditPayment
        && (creditPayment.charge_amount_kobo ?? creditPayment.amount_kobo) === amount
        && creditPayment.currency === currency
        && isSuccessfulCharge
      ) {
        const { error: fulfillmentError } = await supabase.rpc('fulfill_merchant_credit_purchase', {
          p_reference: reference,
          p_provider_data: event.data,
        });
        if (fulfillmentError) {
          console.error('Paystack credit webhook fulfillment failed; the provider will retry.', {
            reference,
            error: fulfillmentError,
          });
          res.status(500).json({ error: 'Credit purchase fulfillment could not be completed.' });
          return;
        }
      }
    }
  }
  res.sendStatus(200);
});

app.use((req, res, next) => {
  if (req.path === '/api/paystack/webhook') {
    next();
    return;
  }
  express.json({ limit: '1mb' })(req, res, next);
});

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email?: string;
    name?: string;
    avatarUrl?: string;
    admin?: boolean;
    superAdmin?: boolean;
    blocked?: boolean;
    userMetadata?: Record<string, unknown>;
  };
}

interface StoredMessage {
  id: string;
  timestamp?: string;
  [key: string]: unknown;
}

const DISCOVERY_EVENT_TYPES = new Set(['VIEW', 'LIKE', 'SAVE', 'SHARE', 'ENQUIRY']);
const PUBLIC_CACHE_TTL_MS = 15_000;
const PUBLIC_CACHE_STALE_MS = 60_000;
const WEB_APP_URL = process.env.APP_URL?.trim() || 'https://www.fabsattire.com';
let postsCache: { expiresAt: number; staleUntil: number; value: unknown } | null = null;
const marketplaceFeedCache = new Map<string, { expiresAt: number; staleUntil: number; value: unknown }>();
const reverseGeocodeCache = new Map<string, { expiresAt: number; value: Record<string, unknown> }>();
const reverseGeocodeRateLimit = new Map<string, number>();
let nominatimQueue: Promise<void> = Promise.resolve();
let lastNominatimRequestAt = 0;

type BusinessLocationTokenPayload = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  location: Pick<UserLocation, 'country' | 'countryCode' | 'state' | 'city'>;
  address: string;
  locationSource?: 'device_geolocation' | 'address_search';
  issuedAt: number;
};

const getLocationSigningSecret = () => process.env.GEOLOCATION_TOKEN_SECRET?.trim()
  || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  || '';

const signLocationPayload = (payload: BusinessLocationTokenPayload) => {
  const secret = getLocationSigningSecret();
  if (!secret) throw new Error('Business location signing secret is not configured.');
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
};

const verifyLocationPayload = (token: unknown): BusinessLocationTokenPayload | null => {
  if (typeof token !== 'string' || token.length > 5000) return null;
  const [encoded, suppliedSignature, extra] = token.split('.');
  const secret = getLocationSigningSecret();
  if (!encoded || !suppliedSignature || extra || !secret) return null;
  const expectedSignature = createHmac('sha256', secret).update(encoded).digest();
  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(suppliedSignature, 'base64url');
  } catch {
    return null;
  }
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as BusinessLocationTokenPayload;
    if (!Number.isFinite(payload.latitude) || payload.latitude < -90 || payload.latitude > 90
      || !Number.isFinite(payload.longitude) || payload.longitude < -180 || payload.longitude > 180
      || !Number.isFinite(payload.accuracyMeters) || payload.accuracyMeters < 0 || payload.accuracyMeters > 100_000
      || !Number.isFinite(payload.issuedAt) || Date.now() - payload.issuedAt > 15 * 60_000
      || typeof payload.address !== 'string'
      || !payload.location || typeof payload.location.country !== 'string') return null;
    return payload;
  } catch {
    return null;
  }
};

const searchBusinessLocationsWithNominatim = async (query: string) => {
  const pending = nominatimQueue.then(async () => {
    const wait = Math.max(0, 1_000 - (Date.now() - lastNominatimRequestAt));
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    lastNominatimRequestAt = Date.now();
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({
      format: 'jsonv2',
      q: query,
      addressdetails: '1',
      limit: '5',
    }).toString();
    const response = await fetch(url, { headers: { 'Accept-Language': 'en', 'User-Agent': 'Fabsattire Marketplace/1.0' }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Address search returned HTTP ${response.status}.`);
    return await response.json() as Array<Record<string, unknown>>;
  });
  nominatimQueue = pending.then(() => undefined, () => undefined);
  return pending;
};

const reverseGeocodeWithNominatim = async (latitude: number, longitude: number) => {
  const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const pending = nominatimQueue.then(async () => {
    const wait = Math.max(0, 1_000 - (Date.now() - lastNominatimRequestAt));
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    lastNominatimRequestAt = Date.now();
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.search = new URLSearchParams({
      format: 'jsonv2',
      lat: String(latitude),
      lon: String(longitude),
      addressdetails: '1',
      zoom: '18',
    }).toString();
    const response = await fetch(url, {
      headers: {
        'Accept-Language': 'en',
        'User-Agent': 'Fabsattire Marketplace/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Reverse geocoder returned HTTP ${response.status}.`);
    const result = await response.json() as Record<string, unknown>;
    if (!result.address || typeof result.address !== 'object' || Array.isArray(result.address)) {
      throw new Error('Reverse geocoder returned no address details.');
    }
    if (reverseGeocodeCache.size >= 2_000) {
      const firstKey = reverseGeocodeCache.keys().next().value;
      if (firstKey) reverseGeocodeCache.delete(firstKey);
    }
    reverseGeocodeCache.set(cacheKey, { expiresAt: Date.now() + 30 * 86_400_000, value: result });
    return result;
  });
  nominatimQueue = pending.then(() => undefined, () => undefined);
  return pending;
};

function setMarketplaceResponseCacheHeaders(req: Request, res: Response) {
  if (req.headers.authorization) {
    res.setHeader('Cache-Control', 'private, no-store');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15, stale-while-revalidate=30');
}

function invalidatePublicCaches() {
  postsCache = null;
  marketplaceFeedCache.clear();
}

async function deleteSupabaseAccount(uid: string) {
  await removeUserFromFollowers(uid);
  await deleteUserUploads(uid);
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const { error } = await supabase.auth.admin.deleteUser(uid);
  if (error && error.code !== 'user_not_found') throw error;
  invalidatePublicCaches();
}

async function readProfile(uid: string) {
  if (supabaseDataEnabled) return snakeToCamel(await getProfile(uid));
  const snapshot = await firestore.collection('profiles').doc(uid).get();
  return snapshot.exists ? snapshot.data() as Record<string, unknown> : null;
}

interface SiteActivityOptions {
  eventType: string;
  summary: string;
  actorId?: string | null;
  actorProfile?: Record<string, unknown> | null;
  targetUserId?: string | null;
  targetProfile?: Record<string, unknown> | null;
  listingId?: string | null;
  listingTitle?: string;
  listingHandle?: string;
  reviewId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

let lastActivityPruneAt = 0;
let activityMigrationWarningShown = false;
const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

function isMissingActivityLogTable(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const details = error as { code?: unknown; message?: unknown };
  return details.code === 'PGRST205'
    || details.code === '42P01'
    || (typeof details.message === 'string'
      && details.message.includes('admin_activity_log')
      && /schema cache|does not exist|not found/i.test(details.message));
}

function warnActivityMigrationUnavailable(error: unknown) {
  if (activityMigrationWarningShown) return;
  activityMigrationWarningShown = true;
  console.warn('Admin activity logging is not active because its database migration has not been applied.', error);
}

function activityProfileValue(profile: Record<string, unknown> | null, ...keys: string[]): string {
  if (!profile) return '';
  for (const key of keys) {
    const value = profile[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

async function pruneSiteActivityLog(): Promise<number> {
  if (supabaseDataEnabled) return pruneAdminActivityLog();
  const cutoff = new Date(Date.now() - ACTIVITY_RETENTION_MS).toISOString();
  let deleted = 0;
  while (true) {
    const expired = await firestore.collection('adminActivityLog')
      .where('occurred_at', '<', cutoff)
      .limit(400)
      .get();
    if (expired.empty) return deleted;
    const batch = firestore.batch();
    expired.docs.forEach(document => batch.delete(document.ref));
    await batch.commit();
    deleted += expired.size;
  }
}

async function recordSiteActivity(options: SiteActivityOptions): Promise<void> {
  const occurredAt = new Date().toISOString();
  const [actorProfile, targetProfile] = await Promise.all([
    options.actorProfile !== undefined
      ? Promise.resolve(options.actorProfile)
      : options.actorId ? readProfile(options.actorId) : Promise.resolve(null),
    options.targetProfile !== undefined
      ? Promise.resolve(options.targetProfile)
      : options.targetUserId ? readProfile(options.targetUserId) : Promise.resolve(null),
  ]);
  if (Date.now() - lastActivityPruneAt >= 60 * 60 * 1000) {
    try {
      await pruneSiteActivityLog();
    } catch (error) {
      if (!supabaseDataEnabled || !isMissingRpcFunction(error, 'prune_admin_activity_log')) throw error;
      warnActivityMigrationUnavailable(error);
    }
    lastActivityPruneAt = Date.now();
  }
  const values = {
    occurred_at: occurredAt,
    event_type: options.eventType.slice(0, 80),
    summary: options.summary.trim().slice(0, 300),
    actor_id: options.actorId || null,
    actor_name: activityProfileValue(actorProfile, 'shopName', 'shop_name', 'name', 'handle') || 'Visitor',
    actor_role: activityProfileValue(actorProfile, 'role'),
    actor_phone: activityProfileValue(actorProfile, 'phone', 'whatsappNumber', 'whatsapp_number').slice(0, 40),
    target_user_id: options.targetUserId || null,
    target_name: activityProfileValue(targetProfile, 'shopName', 'shop_name', 'name', 'handle'),
    target_role: activityProfileValue(targetProfile, 'role'),
    target_phone: activityProfileValue(targetProfile, 'whatsappNumber', 'whatsapp_number', 'phone').slice(0, 40),
    listing_id: options.listingId || null,
    listing_title: (options.listingTitle || '').trim().slice(0, 240),
    listing_handle: (options.listingHandle || activityProfileValue(targetProfile, 'handle')).trim().slice(0, 120),
    review_id: options.reviewId || null,
    metadata: options.metadata || {},
  };
  if (supabaseDataEnabled) {
    try {
      await createAdminActivityLog(values);
    } catch (error) {
      if (!isMissingActivityLogTable(error)) throw error;
      warnActivityMigrationUnavailable(error);
    }
    return;
  }
  const id = randomUUID();
  await firestore.collection('adminActivityLog').doc(id).create({
    ...values,
    id,
  });
}

interface SiteActivityCursor {
  occurredAt: string;
  id: string;
}

function decodeSiteActivityCursor(value: string): SiteActivityCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof parsed.occurredAt !== 'string'
      || !Number.isFinite(Date.parse(parsed.occurredAt))
      || new Date(parsed.occurredAt).toISOString() !== parsed.occurredAt
      || typeof parsed.id !== 'string' || !parsed.id || parsed.id.length > 128
      || (supabaseDataEnabled && !/^\d+$/.test(parsed.id))) return null;
    return { occurredAt: parsed.occurredAt, id: parsed.id };
  } catch {
    return null;
  }
}

function encodeSiteActivityCursor(cursor: SiteActivityCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

async function getSiteActivityPage(options: {
  limit: number;
  cursor?: string;
  startAt: string;
  endAt: string;
  search: string;
  category: AdminActivityCategory;
}) {
  if (supabaseDataEnabled) return getAdminActivityLogPage(options);
  const search = sanitizeActivitySearch(options.search);
  const results: Array<Record<string, unknown>> = [];
  let cursor = options.cursor ? decodeSiteActivityCursor(options.cursor) : null;
  let scanCursor = cursor;
  let scanned = 0;
  let hasMore = false;
  let exhausted = false;
  const pageSize = 200;
  const maximumScannedRows = 2_000;

  while (!exhausted && scanned < maximumScannedRows && results.length <= options.limit) {
    let query = firestore.collection('adminActivityLog')
      .where('occurred_at', '>=', options.startAt)
      .where('occurred_at', '<', options.endAt)
      .orderBy('occurred_at', 'desc')
      .orderBy(FieldPath.documentId(), 'desc');
    if (cursor) query = query.startAfter(cursor.occurredAt, cursor.id);
    const requestedPageSize = Math.min(pageSize, maximumScannedRows - scanned);
    const snapshot = await query.limit(requestedPageSize).get();
    if (snapshot.empty) {
      exhausted = true;
      break;
    }

    scanned += snapshot.size;
    for (const document of snapshot.docs) {
      const occurredAt = document.get('occurred_at');
      cursor = { occurredAt: String(occurredAt), id: document.id };
      scanCursor = cursor;
      const entry = { ...document.data(), id: document.id };
      if (matchesAdminActivityQuery(entry, options.category, search)) results.push(entry);
      if (results.length > options.limit) {
        hasMore = true;
        break;
      }
    }
    if (hasMore) break;
    if (snapshot.size < requestedPageSize) exhausted = true;
  }

  const visibleItems = results.slice(0, options.limit);
  const lastVisible = visibleItems[visibleItems.length - 1];
  if (!hasMore && !exhausted && scanned >= maximumScannedRows && scanCursor) hasMore = true;
  return {
    items: visibleItems,
    nextCursor: hasMore
      ? encodeSiteActivityCursor(lastVisible
        ? { occurredAt: String(lastVisible.occurred_at || lastVisible.occurredAt), id: String(lastVisible.id) }
        : scanCursor!)
      : null,
    hasMore,
  };
}

async function deleteSiteActivityEntries(ids: string[]): Promise<number> {
  if (supabaseDataEnabled) return deleteAdminActivityLogEntries(ids);
  let deletedCount = 0;
  for (let index = 0; index < ids.length; index += 400) {
    const references = ids.slice(index, index + 400).map(id => firestore.collection('adminActivityLog').doc(id));
    const snapshots = await firestore.getAll(...references);
    const existing = snapshots.filter(snapshot => snapshot.exists);
    if (!existing.length) continue;
    const batch = firestore.batch();
    existing.forEach(snapshot => batch.delete(snapshot.ref));
    await batch.commit();
    deletedCount += existing.length;
  }
  return deletedCount;
}

async function deleteSiteActivityRange(startAt: string, endAt: string): Promise<number> {
  if (supabaseDataEnabled) return deleteAdminActivityLogRange(startAt, endAt);
  let deletedCount = 0;
  while (true) {
    const expired = await firestore.collection('adminActivityLog')
      .where('occurred_at', '>=', startAt)
      .where('occurred_at', '<', endAt)
      .limit(400)
      .get();
    if (expired.empty) return deletedCount;
    const batch = firestore.batch();
    expired.docs.forEach(document => batch.delete(document.ref));
    await batch.commit();
    deletedCount += expired.size;
  }
}

async function renameFirestoreListingTitles(
  sellerId: string,
  replacements: Array<{ previousName: string; nextName: string }>,
): Promise<Array<{ id: string; previousTitle: string; title: string }>> {
  const listings = await firestore.collection('posts').where('authorId', '==', sellerId).get();
  const changes: Array<{ id: string; previousTitle: string; title: string }> = [];
  for (const listing of listings.docs) {
    const previousTitle = String(listing.data().title || '');
    const title = replacements.reduce(
      (current, replacement) => replaceSellerNameInTitle(current, replacement.previousName, replacement.nextName),
      previousTitle,
    );
    if (title === previousTitle) continue;
    await listing.ref.update({ title });
    changes.push({ id: listing.id, previousTitle, title });
  }
  return changes;
}

async function writeProfile(uid: string, values: Record<string, unknown>) {
  if (supabaseDataEnabled) return updateProfile(uid, values);
  await firestore.collection('profiles').doc(uid).set(values, { merge: true });
  const snapshot = await firestore.collection('profiles').doc(uid).get();
  return snapshot.data() as Record<string, unknown>;
}

function getPublicSellerLocation(profile: Record<string, unknown>): UserLocation {
  const raw = profile.location && typeof profile.location === 'object' && !Array.isArray(profile.location)
    ? profile.location as Record<string, unknown>
    : {};
  const country = typeof raw.country === 'string' ? raw.country : '';
  const countryCode = typeof raw.countryCode === 'string' ? raw.countryCode : '';
  const state = typeof raw.state === 'string' ? raw.state : '';
  const city = typeof raw.city === 'string' ? raw.city : '';
  const latitude = profile.business_latitude;
  const longitude = profile.business_longitude;
  const isConfirmed = profile.location_status === 'seller_confirmed'
    && typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
  if (!isConfirmed) return { country, countryCode, state, city, verificationStatus: 'needs_confirmation' };
  return {
    country,
    countryCode,
    state,
    city,
    lat: latitude as number,
    lng: longitude as number,
    ...(typeof raw.businessAddress === 'string' ? { businessAddress: raw.businessAddress } : {}),
    ...(typeof profile.location_accuracy_m === 'number' ? { accuracyMeters: profile.location_accuracy_m } : {}),
    verificationStatus: 'seller_confirmed',
    locationSource: 'device_geolocation',
    ...(typeof profile.location_confirmed_at === 'string' ? { confirmedAt: profile.location_confirmed_at } : {}),
  };
}

function pushTokenDocumentId(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function currencyMinorUnitMultiplier(currency: string): number | null {
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  try {
    const fractionDigits = new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits;
    return 10 ** (fractionDigits ?? 2);
  } catch {
    return null;
  }
}

function serializeRecommendationPreferences(values: Record<string, unknown> | null) {
  if (!values) return null;
  const currency = String(values.currency || '').trim().toUpperCase();
  const multiplier = currencyMinorUnitMultiplier(currency) || 100;
  const minorToAmount = (value: unknown) => {
    const minor = typeof value === 'number' ? value
      : typeof value === 'string' && /^\d+$/.test(value) ? Number(value)
      : Number.NaN;
    return Number.isSafeInteger(minor) ? minor / multiplier : null;
  };
  return {
    enabled: values.consented_to_personalization === true,
    categories: Array.isArray(values.preferred_categories) ? values.preferred_categories : [],
    styles: Array.isArray(values.preferred_styles) ? values.preferred_styles : [],
    minimumPrice: minorToAmount(values.minimum_price_minor),
    maximumPrice: minorToAmount(values.maximum_price_minor),
    currency,
    country: String(values.preferred_country || ''),
    state: String(values.preferred_region || ''),
  };
}

async function sendTopicPush(topic: string, title: string, body: string, url: string, type: string) {
  if (!firebaseAdminEnabled) return;
  try {
    const link = new URL(url, WEB_APP_URL).toString();
    await getMessaging().send({
      topic,
      notification: { title, body },
      data: { title, body, url: link, type, tag: `fabrilux-${type}` },
      webpush: {
        notification: { title, body, icon: `${WEB_APP_URL}/logo.png`, badge: `${WEB_APP_URL}/favicon.svg`, tag: `fabrilux-${type}`, data: { url: link } },
        fcmOptions: { link },
      },
    });
  } catch (error) {
    console.warn('Push notification delivery failed.', error);
  }
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const accessToken = header.slice(7);
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  let authenticatedUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
    app_metadata?: Record<string, unknown>;
    google_identity_data?: Record<string, unknown>;
  };

  try {
    if (supabaseUrl && supabaseServiceRoleKey) {
      const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false } });
      const { data: { user }, error } = await supabase.auth.getUser(accessToken);
      if (error || !user) throw new Error('Supabase user is unavailable.');
      authenticatedUser = {
        id: user.id,
        email: user.email,
        user_metadata: user.user_metadata,
        app_metadata: user.app_metadata,
        google_identity_data: user.identities?.find(identity => identity.provider === 'google')?.identity_data,
      };
    } else {
      const token = await adminAuth.verifyIdToken(accessToken);
      authenticatedUser = {
        id: token.uid,
        email: token.email,
      };
    }
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }

  try {
    const profileData = await readProfile(authenticatedUser.id) || {};
    const appMetadata = authenticatedUser.app_metadata || {};
    const userMetadata = authenticatedUser.user_metadata || {};
    const googleIdentityData = authenticatedUser.google_identity_data || {};
    const isAdminFromProfile = profileData.role === 'admin'
      || authenticatedUser.email?.trim().toLowerCase() === 'fountainsdata234@gmail.com'
      || appMetadata.role === 'admin'
      || appMetadata.is_admin === true
      || (authenticatedUser as { admin?: boolean; role?: string }).admin === true
      || (authenticatedUser as { admin?: boolean; role?: string }).role === 'admin';
    const isSuperAdminFromProfile = profileData.isSuperAdmin === true
      || profileData.is_super_admin === true
      || authenticatedUser.email?.trim().toLowerCase() === 'fountainsdata234@gmail.com';
    const name = [userMetadata.name, userMetadata.full_name]
      .find(value => typeof value === 'string' && value.trim());
    const avatarUrl = [userMetadata.avatar_url, userMetadata.picture, googleIdentityData.avatar_url, googleIdentityData.picture]
      .find(value => {
        if (typeof value !== 'string' || !value.trim()) return false;
        try {
          return new URL(value).protocol === 'https:';
        } catch {
          return false;
        }
      });
    req.authUser = {
      uid: authenticatedUser.id,
      email: authenticatedUser.email,
      name: typeof name === 'string' ? name.trim().slice(0, 120) : undefined,
      avatarUrl: typeof avatarUrl === 'string' ? avatarUrl : undefined,
      admin: Boolean(isAdminFromProfile),
      superAdmin: Boolean(isSuperAdminFromProfile),
      blocked: profileData.isBlocked === true || profileData.is_blocked === true,
      userMetadata,
    };
    next();
  } catch (error) {
    console.error('Unable to load authenticated profile.', error);
    res.status(503).json({ error: 'Authentication service is temporarily unavailable. Please try again shortly.' });
  }
}

function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.headers.authorization) {
    next();
    return;
  }
  void requireAuth(req, res, next);
}

function requireActiveAccount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.authUser?.blocked) {
    res.status(403).json({
      code: 'ACCOUNT_BLOCKED',
      error: 'This account is blocked. Marketplace activity is disabled until an administrator reviews your petition.',
    });
    return;
  }
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.authUser?.blocked) {
    res.status(403).json({
      code: 'ACCOUNT_BLOCKED',
      error: 'This account is blocked and cannot access administrator tools.',
    });
    return;
  }
  if (!req.authUser?.admin) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser?.superAdmin) {
    res.status(403).json({ error: 'Primary administrator access required.' });
    return;
  }

  next();
}

type AdminAiPendingAction = {
  id: string;
  expiresAt: number;
  actorId: string;
  targetId: string;
  action: 'block' | 'warn' | 'promote' | 'whatsapp' | 'pause_listing' | 'archive_listing' | 'approve_listing' | 'reject_listing' | 'broadcast';
  reason: string;
  listingId?: string;
  broadcast?: { target: 'all' | 'sellers' | 'buyers'; title: string; body: string };
};
const adminAiPendingActions = new Map<string, AdminAiPendingAction>();

const adminAiCorrections: Record<string, string> = {
  seach: 'search', serach: 'search', findd: 'find', shwo: 'show', profle: 'profile',
  upload: 'lookup', loookup: 'lookup', lokup: 'lookup', locate: 'find',
  tailro: 'tailor', tailer: 'tailor', merchanet: 'merchant', merhcant: 'merchant',
  warnn: 'warn', warnning: 'warn', bloock: 'block', blok: 'block', promot: 'promote',
  promte: 'promote', sellerz: 'sellers', merchat: 'merchant', merchnt: 'merchant',
  fabme: 'fabme',
};

const adminAiVocabulary = new Set([
  'search', 'find', 'lookup', 'locate', 'show', 'get', 'open', 'profile', 'user', 'users', 'name', 'by', 'seller', 'sellers', 'tailor',
  'tailors', 'merchant', 'merchants', 'fabric', 'warn', 'block', 'promote', 'please',
  'the', 'for', 'me', 'account', 'accounts', 'top', 'new', 'latest',   'whatsapp', 'listing', 'listings', 'post', 'posts', 'pause', 'archive', 'approve',
  'reject', 'broadcast', 'announce', 'announcement', 'analytics', 'overview', 'stats',
  'statistics', 'users', 'buyers', 'live', 'published', 'blocked', 'promoted',
  'are', 'you', 'your', 'u', 'serious', 'cant', 'cannot', 'from', 'where', 'is',
]);

const editDistance = (left: string, right: string) => {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let column = 1; column <= left.length; column += 1) {
    let previous = row[0];
    row[0] = column;
    for (let index = 1; index <= right.length; index += 1) {
      const current = row[index];
      row[index] = Math.min(
        row[index] + 1,
        row[index - 1] + 1,
        previous + (left[column - 1] === right[index - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[right.length];
};

const normalizeAdminAiPrompt = (prompt: string) => prompt
  .toLowerCase()
  .replace(/[^\p{L}\p{N}@._' -]/gu, ' ')
  .split(/\s+/)
  .filter(Boolean)
  .map(word => {
    if (adminAiCorrections[word]) return adminAiCorrections[word];
    if (word.startsWith('@') || word.length < 4) return word;
    const closeWord = [...adminAiVocabulary].find(candidate => (
      editDistance(word, candidate) <= Math.max(1, Math.floor(candidate.length * 0.25))
    ));
    return closeWord || word;
  })
  .join(' ');

const adminAiIntentWords = adminAiVocabulary;

const adminAiTargetStopWords = new Set([
  'that', 'with', 'because', 'for', 'saying', 'says', 'message', 'posted', 'posting',
  'picture', 'photo', 'image', 'wrong', 'the', 'a', 'an', 'on', 'in', 'to',
]);

const getAdminAiTargetPhrase = (normalized: string) => {
  const actionIndex = normalized.search(/\b(warn|block|promote|whatsapp|contact|message|chat)\b/);
  if (actionIndex < 0) return '';
  const remainder = normalized.slice(actionIndex).replace(/^\s*(warn|block|promote|whatsapp|contact|message|chat)\b\s*/, '');
  const words = remainder.split(/\s+/);
  const targetWords: string[] = [];
  for (const word of words) {
    if (adminAiTargetStopWords.has(word)) break;
    if (word === 'on' || word === 'via') break;
    if (word.length > 1) targetWords.push(word);
  }
  return targetWords.join(' ');
};

function requireAbuseLimit(action: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    void enforceAbuseLimit(req as AuthenticatedRequest, res, action)
      .then(allowed => {
        if (allowed) next();
      })
      .catch(next);
  };
}

async function enforceAbuseLimit(
  req: AuthenticatedRequest,
  res: Response,
  action: string,
  targetId?: string,
): Promise<boolean> {
  const allowed = await consumeMarketplaceAbuseLimit({
    action,
    actorId: req.authUser!.uid,
    targetId,
  });
  if (!allowed) {
    res.status(429).json({ error: 'This action is temporarily limited. Please try again later.' });
    return false;
  }
  return true;
}

function reviewRoute(handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req as AuthenticatedRequest, res).catch(error => {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      const message = error instanceof Error ? error.message : 'Review request failed.';
      if (code === '42501') {
        if (message === 'Service role required') {
          res.status(503).json({
            error: 'Reviews are temporarily unavailable while the review service is being configured. Please try again shortly.',
            code: 'REVIEWS_TEMPORARILY_UNAVAILABLE',
          });
        } else if (message === 'This listing cannot receive your review' || message === 'This seller cannot receive your review') {
          res.status(403).json({ error: 'You cannot review your own listing or seller profile.', code: 'SELF_REVIEW_FORBIDDEN' });
        } else if (message === 'This account cannot submit reviews') {
          res.status(403).json({ error: 'This account is not eligible to submit reviews.', code: 'REVIEW_ACCOUNT_FORBIDDEN' });
        } else {
          res.status(403).json({ error: "You don't have permission to perform this action.", code: 'FORBIDDEN' });
        }
      } else if (code === '22023') {
        const safeMessage = message === 'Review submission limit reached. Try again tomorrow.'
          || message === 'The 14-day review edit window has ended'
          ? message
          : 'Please check your review details and try again.';
        res.status(400).json({ error: safeMessage, code: 'INVALID_REVIEW' });
      } else if (code === '23505') {
        res.status(409).json({ error: 'A matching review, report, or appeal already exists.', code: 'ALREADY_EXISTS' });
      } else if (code === 'P0002') {
        res.status(404).json({ error: 'This review or listing is no longer available.', code: 'NOT_FOUND' });
      } else if (code === '42883' || code.startsWith('PGRST')) {
        res.status(503).json({ error: 'Reviews are temporarily unavailable while the review service is being updated. Please try again shortly.', code: 'REVIEWS_TEMPORARILY_UNAVAILABLE' });
      } else {
        console.error('Review request failed.', { code, message });
        next(error);
      }
    });
  };
}

function snakeToCamel<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => snakeToCamel(item)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
    snakeToCamel(entry),
  ])) as T;
}

function listingText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/<[^>]*>/g, '').trim().slice(0, limit);
}

function isOwnedListingAsset(value: unknown, userId: string): value is string {
  if (typeof value !== 'string') return false;
  if (isOwnedCloudinaryImageUrl(value, userId)) return true;
  try {
    const url = new URL(value);
    const projectUrl = new URL(process.env.SUPABASE_URL!);
    return (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
      && url.origin === projectUrl.origin
      && url.pathname.startsWith(`/storage/v1/object/public/uploads/posts/${userId}/`);
  } catch {
    return false;
  }
}

function validateListingInput(input: Record<string, unknown>, userId: string, profile: Record<string, unknown>, unchangedLegacyImageUrl?: string) {
  const role = profile.role;
  const listingType = input.listingType;
  if (listingType !== 'CLOTHING' && listingType !== 'FABRIC' && listingType !== 'TAILOR_PORTFOLIO') {
    return { error: 'Choose a valid listing type.' };
  }
  if ((role === 'fabric_seller' && listingType !== 'FABRIC')
    || (role === 'tailor' && listingType === 'FABRIC')
    || (role !== 'tailor' && role !== 'fabric_seller')) {
    return { error: 'This listing type is not available for your seller account.' };
  }

  const sellerName = listingText(profile.shop_name || profile.shopName || profile.name, 120) || 'Atelier seller';
  const title = listingText(input.title, 160)
    || `${listingType === 'FABRIC' ? 'New fabric' : 'New design'} by ${sellerName}`.slice(0, 160);
  const description = listingText(input.description, 3000);
  if (title.length < 3) return { error: 'Enter a title of at least 3 characters.' };

  if (Array.isArray(input.imageAssets) && input.imageAssets.length > 8) return { error: 'A listing can include up to 8 images.' };
  const rawAssets = Array.isArray(input.imageAssets) ? input.imageAssets : [];
  const imageAssets: Array<Record<string, unknown>> = [];
  for (const entry of rawAssets) {
    if (!entry || typeof entry !== 'object') return { error: 'Listing images must be uploaded through the secure image uploader.' };
    const asset = entry as Record<string, unknown>;
    const unchangedLegacyAsset = rawAssets.length === 1 && asset.url === unchangedLegacyImageUrl;
    if ((!isOwnedListingAsset(asset.url, userId) && !unchangedLegacyAsset)
      || (asset.thumbnailUrl !== undefined && !isOwnedListingAsset(asset.thumbnailUrl, userId))) {
      return { error: 'Use images uploaded to your seller account through the secure image uploader.' };
    }
    imageAssets.push({
      url: asset.url,
      ...(typeof asset.thumbnailUrl === 'string' ? { thumbnailUrl: asset.thumbnailUrl } : {}),
      ...(Number.isInteger(asset.width) && Number(asset.width) > 0 ? { width: Number(asset.width) } : {}),
      ...(Number.isInteger(asset.height) && Number(asset.height) > 0 ? { height: Number(asset.height) } : {}),
      mimeType: 'image/jpeg',
    });
  }
  const imageUrl = typeof input.imageUrl === 'string' && (isOwnedListingAsset(input.imageUrl, userId) || input.imageUrl === unchangedLegacyImageUrl)
    ? input.imageUrl
    : imageAssets[0]?.url;
  if (imageAssets.length === 0 && unchangedLegacyImageUrl && imageUrl === unchangedLegacyImageUrl) imageAssets.push({ url: unchangedLegacyImageUrl });
  if (!imageUrl || imageAssets.length === 0) return { error: 'Upload at least one listing image.' };
  if (!imageAssets.some(asset => asset.url === imageUrl)) return { error: 'The primary image must be one of the uploaded listing images.' };

  const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currency)) return { error: 'Enter a valid three-letter currency code.' };
  const priceMin = input.priceMin === undefined || input.priceMin === null || input.priceMin === '' ? null : Number(input.priceMin);
  const priceMax = input.priceMax === undefined || input.priceMax === null || input.priceMax === '' ? null : Number(input.priceMax);
  if ((priceMin !== null && (!Number.isFinite(priceMin) || priceMin < 0 || priceMin > 1_000_000_000))
    || (priceMax !== null && (!Number.isFinite(priceMax) || priceMax < 0 || priceMax > 1_000_000_000))
    || (priceMin !== null && priceMax !== null && priceMax < priceMin)) {
    return { error: 'Enter a valid non-negative price or price range.' };
  }
  const stockQuantity = input.stockQuantity === undefined || input.stockQuantity === null || input.stockQuantity === '' ? null : Number(input.stockQuantity);
  if (stockQuantity !== null && (!Number.isFinite(stockQuantity) || stockQuantity <= 0 || stockQuantity > 1_000_000_000)) {
    return { error: 'Available stock must be greater than zero; leave it blank if quantity is not tracked.' };
  }
  const rawDetails = input.listingDetails && typeof input.listingDetails === 'object'
    ? input.listingDetails as Record<string, unknown>
    : {};
  const listingDetails: Record<string, unknown> = {};
  let availability = 'available';
  if (listingType === 'FABRIC') {
    const material = listingText(rawDetails.material, 100);
    const colour = listingText(rawDetails.colour, 80);
    const priceUnit = ['yard', 'metre', 'piece', 'roll'].includes(String(rawDetails.priceUnit))
      ? String(rawDetails.priceUnit)
      : rawDetails.priceUnit === undefined || rawDetails.priceUnit === null || rawDetails.priceUnit === ''
        ? 'piece'
        : '';
    const minimumOrder = rawDetails.minimumOrder === undefined || rawDetails.minimumOrder === null || rawDetails.minimumOrder === ''
      ? 1
      : Number(rawDetails.minimumOrder);
    if (!priceUnit || !Number.isFinite(minimumOrder) || minimumOrder <= 0) {
      return { error: 'Enter a valid fabric price unit and minimum order.' };
    }
    if (stockQuantity !== null && minimumOrder > stockQuantity) return { error: 'Minimum order cannot exceed the available quantity.' };
    const width = rawDetails.width === undefined || rawDetails.width === null || rawDetails.width === '' ? null : Number(rawDetails.width);
    if (width !== null && (!Number.isFinite(width) || width <= 0 || width > 100_000)) {
      return { error: 'Fabric width must be a positive measurement.' };
    }
    Object.assign(listingDetails, {
      ...(material ? { material } : {}),
      ...(colour ? { colour } : {}),
      pattern: listingText(rawDetails.pattern, 100),
      ...(width !== null ? { width } : {}),
      widthUnit: rawDetails.widthUnit === 'in' ? 'in' : 'cm',
      priceUnit,
      minimumOrder,
    });
    if (stockQuantity !== null) availability = 'limited';
  } else {
    const garmentType = listingText(rawDetails.garmentType, 100);
    const fulfilment = rawDetails.fulfilment === undefined || rawDetails.fulfilment === null || rawDetails.fulfilment === ''
      ? 'ready_made'
      : rawDetails.fulfilment;
    if (listingType === 'CLOTHING' && !['ready_made', 'made_to_order'].includes(String(fulfilment))) {
      return { error: 'Choose a valid clothing fulfilment option.' };
    }
    const leadTimeDays = rawDetails.leadTimeDays === undefined || rawDetails.leadTimeDays === null || rawDetails.leadTimeDays === '' ? null : Number(rawDetails.leadTimeDays);
    if (leadTimeDays !== null && (!Number.isInteger(leadTimeDays) || leadTimeDays < 0 || leadTimeDays > 365)) {
      return { error: 'Lead time must be a whole number between 0 and 365 days.' };
    }
    Object.assign(listingDetails, {
      ...(garmentType ? { garmentType } : {}),
      gender: listingText(rawDetails.gender, 40),
      sizes: Array.isArray(rawDetails.sizes) ? rawDetails.sizes
        .filter((size): size is string => typeof size === 'string').map(size => listingText(size, 20)).filter(Boolean).slice(0, 20) : [],
      customizationOptions: Array.isArray(rawDetails.customizationOptions) ? rawDetails.customizationOptions
        .filter((option): option is string => typeof option === 'string').map(option => listingText(option, 80)).filter(Boolean).slice(0, 20) : [],
      ...(leadTimeDays !== null ? { leadTimeDays } : {}),
      ...(fulfilment === 'ready_made' || fulfilment === 'made_to_order' ? { fulfilment } : {}),
    });
    if (fulfilment === 'made_to_order') availability = 'made_to_order';
    else if (stockQuantity !== null) availability = 'limited';
  }

  const tags = Array.isArray(input.tags)
    ? input.tags.filter((tag): tag is string => typeof tag === 'string')
      .map(tag => listingText(tag, 40)).filter(Boolean).slice(0, 20)
    : [];
  const imageAlt = listingText(input.imageAlt, 250) || `${title} by ${sellerName}`;
  return {
    value: {
      listing_type: listingType,
      title,
      description,
      category_id: listingText(input.categoryId, 80) || null,
      tags,
      currency,
      location: profile.location && typeof profile.location === 'object' ? profile.location : {},
      image_url: imageUrl,
      image_assets: imageAssets,
      image_alt: imageAlt,
      pricing: { currency, basic: priceMin ?? 0, premiumMaterial: 0, bespokeComplexity: 0 },
      price_min: priceMin,
      price_max: priceMax,
      stock_quantity: stockQuantity,
      availability,
      listing_details: listingDetails,
    },
  };
}

function cleanProfile(input: Record<string, unknown>, allowAdmin: boolean) {
  return {
    name: typeof input.name === 'string' ? input.name.trim().slice(0, 120) : '',
    ...(allowAdmin && input.role === 'admin' ? { role: 'admin' } : ['buyer', 'tailor', 'fabric_seller'].includes(String(input.role)) ? { role: input.role } : {}),
    phone: typeof input.phone === 'string' ? input.phone.slice(0, 40) : '',
    countryCode: typeof input.countryCode === 'string' ? input.countryCode.slice(0, 8) : '',
    location: input.location && typeof input.location === 'object' ? input.location : {},
    whatsappNumber: typeof input.whatsappNumber === 'string' ? input.whatsappNumber.slice(0, 40) : '',
    shopName: typeof input.shopName === 'string' ? input.shopName.trim().slice(0, 120) : '',
    bio: typeof input.bio === 'string' ? input.bio.trim().slice(0, 1000) : '',
    handle: typeof input.handle === 'string' ? input.handle.trim().slice(0, 60) : '',
    avatarUrl: typeof input.avatarUrl === 'string' ? input.avatarUrl.slice(0, 2_000_000) : '',
    ...(typeof input.isWarned === 'boolean' ? { isWarned: input.isWarned } : {}),
    ...(typeof input.warningNote === 'string' ? { warningNote: input.warningNote.trim().slice(0, 500) } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function buildProfileUpdate(input: Record<string, unknown>) {
  const updates: Record<string, unknown> = {};

  if (typeof input.name === 'string') updates.name = input.name.trim().slice(0, 120);
  if (typeof input.role === 'string' && ['buyer', 'tailor', 'fabric_seller'].includes(input.role)) updates.role = input.role;
  if (typeof input.phone === 'string') updates.phone = input.phone.slice(0, 40);
  if (typeof input.countryCode === 'string') updates.countryCode = input.countryCode.slice(0, 8);
  if (input.location && typeof input.location === 'object' && !Array.isArray(input.location)) {
    const serializedLocation = JSON.stringify(input.location);
    if (serializedLocation.length <= 10_000) {
      updates.location = JSON.parse(serializedLocation) as Record<string, unknown>;
    }
  }
  if (typeof input.whatsappNumber === 'string') updates.whatsappNumber = input.whatsappNumber.slice(0, 40);
  if (typeof input.shopName === 'string') updates.shopName = input.shopName.trim().slice(0, 120);
  if (typeof input.bio === 'string') updates.bio = input.bio.trim().slice(0, 1000);
  if (typeof input.handle === 'string') updates.handle = input.handle.trim().slice(0, 60);
  if (typeof input.avatarUrl === 'string') {
    const avatarUrl = input.avatarUrl.trim();
    if (!avatarUrl) {
      updates.avatarUrl = '';
    } else if (/^https:\/\//i.test(avatarUrl) && avatarUrl.length <= 2048) {
      updates.avatarUrl = avatarUrl;
    }
  }
  if (input.promotionTargeting && typeof input.promotionTargeting === 'object' && !Array.isArray(input.promotionTargeting)) {
    const targeting = input.promotionTargeting as Record<string, unknown>;
    updates.promotionTargeting = {
      locations: Array.isArray(targeting.locations) ? targeting.locations.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean).slice(0, 20) : [],
      categories: Array.isArray(targeting.categories) ? targeting.categories.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean).slice(0, 20) : [],
      audiences: Array.isArray(targeting.audiences) ? targeting.audiences.filter((item): item is string => ['Men', 'Women', 'Children'].includes(item)).slice(0, 3) : [],
      objective: ['Profile visits', 'Project views', 'Enquiries'].includes(String(targeting.objective)) ? targeting.objective : 'Profile visits',
    };
  }
  if (typeof input.isPromoted === 'boolean') updates.isPromoted = input.isPromoted;
  if (typeof input.isBlocked === 'boolean') updates.isBlocked = input.isBlocked;
  if (typeof input.isWarned === 'boolean') updates.isWarned = input.isWarned;
  if (typeof input.warningNote === 'string') updates.warningNote = input.warningNote.trim().slice(0, 500);
  // Privilege/sensitive fields are server-controlled and must not be client-writable through generic profile updates.
  delete updates.isSuperAdmin;
  delete updates.addedByEmail;
  delete updates.followers;
  updates.updatedAt = new Date().toISOString();

  return updates;
}

app.get('/api/health', async (_req, res) => {
  const supabaseConfigured = Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const cloudinaryConfiguredForTelemetry = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim()
      && process.env.CLOUDINARY_API_KEY?.trim()
      && process.env.CLOUDINARY_API_SECRET?.trim(),
  );
  const telemetryConfigured = Boolean(process.env.SUPABASE_PROJECT_REF?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    service: 'atelier-api',
    dependencies: {
      supabase: supabaseConfigured ? 'configured' : 'missing_configuration',
      cloudinaryTelemetry: cloudinaryConfiguredForTelemetry ? 'configured' : 'not_configured',
      supabaseMetrics: telemetryConfigured ? 'configured' : 'not_configured',
    },
    checkedAt: new Date().toISOString(),
  });
});

const CONTACT_RECIPIENT = 'fountainsdata234@gmail.com';
const contactSubmissions = new Map<string, number[]>();
app.post('/api/contact', async (req: Request, res: Response) => {
  const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body as Record<string, unknown>
    : {};
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  const honeypot = typeof input.website === 'string' ? input.website.trim() : '';
  if (honeypot) {
    res.status(200).json({ ok: true });
    return;
  }
  if (name.length < 2 || name.length > 100
    || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !['Account support', 'Seller or listing question', 'Partnership opportunity', 'Payments and plans', 'Something else'].includes(subject)
    || message.length < 10 || message.length > 4000) {
    res.status(400).json({ error: 'Please check your name, email, topic, and message, then try again.' });
    return;
  }

  const now = Date.now();
  const recentAttempts = (contactSubmissions.get(email) || []).filter(timestamp => now - timestamp < 15 * 60_000);
  if (recentAttempts.length >= 5) {
    res.status(429).json({ error: 'Too many messages were sent from this email. Please try again in 15 minutes.' });
    return;
  }
  recentAttempts.push(now);
  contactSubmissions.set(email, recentAttempts);
  for (const [key, timestamps] of contactSubmissions) {
    if (!timestamps.some(timestamp => now - timestamp < 15 * 60_000)) contactSubmissions.delete(key);
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim();
  if (!resendApiKey || !from) {
    res.status(503).json({ error: 'The contact form is temporarily unavailable. Please use WhatsApp instead.' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [CONTACT_RECIPIENT],
        reply_to: email,
        subject: `[FABSATTIRE Contact] ${subject}`,
        text: `Name: ${name}\nEmail: ${email}\nTopic: ${subject}\n\nMessage:\n${message}`,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error('Contact email provider rejected a message.', { status: response.status });
      res.status(502).json({ error: 'We could not deliver your message right now. Please try WhatsApp or try again shortly.' });
      return;
    }
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Contact email delivery failed.', error);
    res.status(502).json({ error: 'We could not deliver your message right now. Please try WhatsApp or try again shortly.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/location/countries', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.json(listLocationCountries());
});

app.get('/api/location/currencies', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.json(listLocationCurrencies());
});

app.get('/api/location/search-business', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
  if (query.length < 3) {
    res.status(400).json({ error: 'Enter at least 3 characters to search for a shop address.' });
    return;
  }
  try {
    const results = await searchBusinessLocationsWithNominatim(query);
    const locations = results.flatMap(result => {
      const latitude = Number(result.lat);
      const longitude = Number(result.lon);
      const address = result.address && typeof result.address === 'object' ? result.address as Record<string, unknown> : {};
      const text = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 120) : '';
      const country = text(address.country);
      const city = text(address.city || address.town || address.village || address.municipality || address.suburb);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !country || !city) return [];
      const location: UserLocation = {
        country,
        countryCode: text(address.country_code).toUpperCase(),
        state: text(address.state || address.province || address.region || address.county),
        city,
        lat: latitude,
        lng: longitude,
        businessAddress: text(result.display_name),
      };
      return [{ location, confirmationToken: signLocationPayload({ latitude, longitude, accuracyMeters: 0, location, address: location.businessAddress || query, locationSource: 'address_search', issuedAt: Date.now() }) }];
    });
    res.set('Cache-Control', 'private, no-store');
    res.json(locations);
  } catch (error) {
    console.error('Business address search failed.', error);
    res.status(503).json({ error: 'Shop address search is temporarily unavailable. Please retry.' });
  }
});

app.post('/api/location/reverse-business', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const profile = await readProfile(req.authUser!.uid);
  if (profile?.role !== 'tailor' && profile?.role !== 'fabric_seller') {
    res.status(403).json({ error: 'Only seller accounts can confirm a business location.' });
    return;
  }
  const latitude = req.body?.lat;
  const longitude = req.body?.lng;
  const accuracyMeters = req.body?.accuracyMeters;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 100_000) {
    res.status(400).json({ error: 'Share a valid current device position.' });
    return;
  }

  const lastLookup = reverseGeocodeRateLimit.get(req.authUser!.uid) || 0;
  if (Date.now() - lastLookup < 10_000) {
    res.status(429).json({ error: 'Please wait a few seconds before detecting the location again.' });
    return;
  }
  reverseGeocodeRateLimit.set(req.authUser!.uid, Date.now());
  if (reverseGeocodeRateLimit.size > 5_000) {
    for (const [userId, timestamp] of reverseGeocodeRateLimit) {
      if (Date.now() - timestamp > 10 * 60_000) reverseGeocodeRateLimit.delete(userId);
    }
  }

  try {
    const reverse = await reverseGeocodeWithNominatim(latitude, longitude);
    const address = reverse.address as Record<string, unknown>;
    const text = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 120) : '';
    const country = text(address.country);
    const countryCode = text(address.country_code).toUpperCase();
    const city = text(address.city || address.town || address.village || address.municipality || address.hamlet || address.suburb);
    const state = text(address.state || address.province || address.region || address.county);
    if (!country || !city) {
      res.status(422).json({ error: 'The detected point could not be matched to a city and country. Move outdoors and retry.' });
      return;
    }
    const geocodedAddress = typeof reverse.display_name === 'string' ? reverse.display_name.trim().slice(0, 300) : '';
    if (!geocodedAddress) {
      res.status(422).json({ error: 'The detected point did not return a usable address. Please retry.' });
      return;
    }
    const location: UserLocation = { country, countryCode, state, city };
    const confirmationToken = signLocationPayload({
      latitude,
      longitude,
      accuracyMeters,
      location,
      address: geocodedAddress,
      issuedAt: Date.now(),
    });
    res.set('Cache-Control', 'private, no-store');
    res.json({
      location: {
        ...location,
        lat: latitude,
        lng: longitude,
        accuracyMeters,
        businessAddress: geocodedAddress,
      },
      confirmationToken,
    });
  } catch (error) {
    console.error('Seller business address could not be reverse-geocoded.', error);
    res.status(503).json({ error: 'Address lookup is temporarily unavailable. Please retry in a moment.' });
  }
});

app.put('/api/profile/business-location', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const profile = await readProfile(req.authUser!.uid);
  if (profile?.role !== 'tailor' && profile?.role !== 'fabric_seller') {
    res.status(403).json({ error: 'Only seller accounts can update a business location.' });
    return;
  }
  if (req.body?.confirmBusinessLocation !== true) {
    res.status(400).json({ error: 'Confirm that this detected point is your public business location.' });
    return;
  }
  const signedLocation = verifyLocationPayload(req.body?.confirmationToken);
  if (!signedLocation) {
    res.status(400).json({ error: 'This location confirmation expired or is invalid. Detect your location again.' });
    return;
  }
  const businessAddress = typeof req.body?.businessAddress === 'string'
    ? req.body.businessAddress.trim().slice(0, 300)
    : '';
  if (!businessAddress) {
    res.status(400).json({ error: 'Add a business address before confirming your location.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'profile_write', req.authUser!.uid)) return;

  const confirmedAt = new Date().toISOString();
  const location: UserLocation = {
    ...signedLocation.location,
    lat: signedLocation.latitude,
    lng: signedLocation.longitude,
    accuracyMeters: signedLocation.accuracyMeters,
    businessAddress,
    verificationStatus: 'seller_confirmed',
    locationSource: signedLocation.locationSource || 'device_geolocation',
    confirmedAt,
  };
  try {
    await updateProfile(req.authUser!.uid, {
      location,
      businessLatitude: signedLocation.latitude,
      businessLongitude: signedLocation.longitude,
      locationAccuracyM: signedLocation.accuracyMeters,
      locationStatus: 'seller_confirmed',
      locationConfirmedAt: confirmedAt,
      updatedAt: confirmedAt,
    });
    res.set('Cache-Control', 'private, no-store');
    res.json(location);
  } catch (error) {
    console.error('Seller business location could not be saved.', error);
    res.status(503).json({ error: 'Your business location could not be saved. Please try again.' });
  }
});

app.get('/api/sellers/nearby', async (req, res) => {
  const latitude = typeof req.query.lat === 'string' ? Number(req.query.lat) : NaN;
  const longitude = typeof req.query.lng === 'string' ? Number(req.query.lng) : NaN;
  const radiusKm = typeof req.query.radiusKm === 'string' ? Number(req.query.radiusKm) : NaN;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || ![1, 5, 10, 25, 50].includes(radiusKm)) {
    res.status(400).json({ error: 'Use valid coordinates and a supported 1, 5, 10, 25, or 50 km radius.' });
    return;
  }
  try {
    const sellers = await findNearbySellers(latitude, longitude, radiusKm);
    res.set('Cache-Control', 'private, no-store');
    res.json(sellers);
  } catch (error) {
    console.error('Nearby confirmed-seller search failed.', error);
    res.status(503).json({ error: 'Nearby sellers could not be loaded. Please retry.' });
  }
});

app.post('/api/location/resolve', (req, res) => {
  const locations = req.body?.locations;
  if (!Array.isArray(locations) || locations.length === 0 || locations.length > 250) {
    res.status(400).json({ error: 'Resolve between 1 and 250 seller locations at a time.' });
    return;
  }
  const candidates: Array<{ id: string; location: UserLocation }> = [];
  for (const entry of locations as unknown[]) {
    if (!entry || typeof entry !== 'object') {
      res.status(400).json({ error: 'Each seller location must include an id and location.' });
      return;
    }
    const item = entry as Record<string, unknown>;
    const location = item.location;
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128
      || !location || typeof location !== 'object') {
      res.status(400).json({ error: 'Each seller location must include an id and location.' });
      return;
    }
    const value = location as Record<string, unknown>;
    const fields = ['country', 'countryCode', 'state', 'city'] as const;
    if (fields.some(field => value[field] !== undefined
      && (typeof value[field] !== 'string' || value[field].length > 120))
      || (value.lat !== undefined && typeof value.lat !== 'number')
      || (value.lng !== undefined && typeof value.lng !== 'number')) {
      res.status(400).json({ error: 'Seller location fields must be valid text or coordinates.' });
      return;
    }
    const stringField = (field: string) => typeof value[field] === 'string' ? (value[field] as string).trim().slice(0, 120) : '';
    candidates.push({
      id: item.id,
      location: {
        country: stringField('country'),
        countryCode: stringField('countryCode'),
        state: stringField('state'),
        city: stringField('city'),
        ...(typeof value.lat === 'number' ? { lat: value.lat } : {}),
        ...(typeof value.lng === 'number' ? { lng: value.lng } : {}),
      },
    });
  }
  const resolved = candidates.flatMap(({ id, location }) => {
    const mapLocation = resolveMapLocation(location);
    return mapLocation ? [{ id, location: mapLocation }] : [];
  });
  res.set('Cache-Control', 'private, no-store');
  res.json(resolved);
});

app.get('/api/location/countries/:countryCode/states', (req, res) => {
  const regions = listLocationRegions(req.params.countryCode);
  if (!regions) {
    res.status(404).json({ error: 'Choose a country from the suggestions.' });
    return;
  }
  res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.json(regions);
});

app.get('/api/location/countries/:countryCode/states/:regionCode/cities', (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (query.length > 80) {
    res.status(400).json({ error: 'Search for a shorter city name.' });
    return;
  }
  const cities = searchLocationCities(req.params.countryCode, req.params.regionCode, query);
  if (!cities) {
    res.status(404).json({ error: 'Choose a state from the suggestions.' });
    return;
  }
  res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.json(cities);
});

app.post('/api/push/subscribe', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token || token.length > 4096) {
    res.status(400).json({ error: 'A valid push subscription token is required.' });
    return;
  }

  const uid = req.authUser!.uid;
  if (supabaseDataEnabled) {
    try {
      const previousUid = await getPushTokenOwner(token);
      await Promise.all([
        getMessaging().subscribeToTopic(token, `user_${uid}`),
        getMessaging().subscribeToTopic(token, 'marketplace_updates'),
      ]);
      if (previousUid && previousUid !== uid) {
        await getMessaging().unsubscribeFromTopic(token, `user_${previousUid}`).catch(() => undefined);
      }
      await savePushToken(uid, token);
      res.json({ ok: true });
    } catch (error) {
      await Promise.all([
        getMessaging().unsubscribeFromTopic(token, `user_${uid}`).catch(() => undefined),
        getMessaging().unsubscribeFromTopic(token, 'marketplace_updates').catch(() => undefined),
      ]);
      console.error('Supabase push subscription registration failed.', error);
      res.status(503).json({ error: 'Push alerts could not be enabled on this device.' });
    }
    return;
  }
  const tokenRef = firestore.collection('pushTokens').doc(pushTokenDocumentId(token));
  const existing = await tokenRef.get();
  const previousUid = existing.data()?.uid;
  if (typeof previousUid === 'string' && previousUid !== uid) {
    await getMessaging().unsubscribeFromTopic(token, `user_${previousUid}`).catch(() => undefined);
  }
  try {
    await Promise.all([
      getMessaging().subscribeToTopic(token, `user_${uid}`),
      getMessaging().subscribeToTopic(token, 'marketplace_updates'),
    ]);
    await tokenRef.set({ uid, token, updatedAt: FieldValue.serverTimestamp() });
    res.json({ ok: true });
  } catch (error) {
    console.error('Push subscription registration failed.', error);
    res.status(503).json({ error: 'Push alerts could not be enabled on this device.' });
  }
});

app.get('/api/seller-collections', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  if (supabaseDataEnabled) {
    res.json(snakeToCamel(await getSellerCollections(req.authUser!.uid)));
    return;
  }
  const snapshot = await firestore.collection('profiles').doc(req.authUser!.uid)
    .collection('sellerCollections').orderBy('createdAt', 'desc').limit(50).get();
  res.json(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) })));
});

app.get('/api/public/seller-collections', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  try {
    await refreshActiveAdminIdentityValues();
  } catch (error) {
    console.error('Administrator identities could not be refreshed for public collections.', error);
    res.status(503).json({ error: 'Public seller collections are temporarily unavailable.' });
    return;
  }
  if (supabaseDataEnabled) {
    const collections = await getAllSellerCollections();
    res.json(snakeToCamel(collections
      .filter(collection => isPublicProfileVisible((collection.seller || {}) as Record<string, unknown>))
      .map(({ seller: _seller, ...collection }) => collection)));
    return;
  }
  const snapshot = await firestore.collectionGroup('sellerCollections').orderBy('createdAt', 'desc').limit(200).get();
  const profiles = await firestore.collection('profiles').get();
  const publicProfileIds = new Set(profiles.docs
    .filter(doc => isPublicProfileVisible(doc.data() as Record<string, unknown>))
    .map(doc => doc.id));
  res.json(snapshot.docs
    .filter(doc => publicProfileIds.has(doc.ref.parent.parent?.id || String(doc.data().sellerId || '')))
    .map(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) })));
});

app.get('/api/public/seo/collections-sitemap.xml', async (_req: Request, res: Response) => {
  try {
    const entries = await getGoogleReadyCollectionSitemapEntries();
    if (entries.length >= 50_000) {
      console.error('Collection sitemap reached the 50,000 URL protocol limit.');
    }
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600');
    res.type('application/xml').send(buildCollectionImageSitemap(entries, 'https://www.fabsattire.com'));
  } catch (error) {
    console.error('Google-ready collection sitemap could not be generated.', error);
    res.status(503).type('text/plain').send('Collection sitemap is temporarily unavailable.');
  }
});

app.get('/api/marketplace/style-references', async (req: Request, res: Response) => {
  const requestedLimit = Number(req.query.limit);
  const limit = Number.isInteger(requestedLimit) ? Math.min(30, Math.max(1, requestedLimit)) : 15;
  const requestedOffset = Number(req.query.offset);
  const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, Math.min(requestedOffset, 1_000_000)) : 0;
  const page = await listMarketplaceStyleReferences(offset, limit);
  res.json({
    items: page.items.map(item => ({
      id: String(item.id),
      imageUrl: String(item.image_url),
      createdAt: String(item.created_at),
    })),
    nextCursor: page.nextOffset === null ? null : String(page.nextOffset),
    hasMore: page.nextOffset !== null,
  });
});

app.post(
  '/api/admin/style-references',
  requireAuth,
  requireActiveAccount,
  requireAdmin,
  requireAbuseLimit('image_upload'),
  (req: Request, res: Response, next: NextFunction) => {
    upload.array('images', 10)(req, res, error => {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_UNEXPECTED_FILE') {
        res.status(400).json({ error: 'Choose no more than 10 style reference images at a time.' });
        return;
      }
      if (error) {
        next(error);
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res: Response) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0 || files.length > 10) {
      res.status(400).json({ error: 'Choose between 1 and 10 style reference images at a time.' });
      return;
    }
    if (!cloudinaryConfigured) {
      res.status(503).json({ error: 'Media uploads are temporarily unavailable. Please try again later.' });
      return;
    }

    const preparedImages: Buffer[] = [];
    try {
      for (const file of files) {
        if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
          res.status(413).json({ error: 'Each style reference image must be 3 MB or smaller.' });
          return;
        }
        const detectedImageMime = detectImageMime(file.buffer);
        if (!detectedImageMime || !['image/jpeg', 'image/png', 'image/webp'].includes(detectedImageMime)) {
          res.status(400).json({ error: 'Use valid JPEG, PNG, or WebP images for style references.' });
          return;
        }
        let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
        try {
          metadata = await sharp(file.buffer, { limitInputPixels: 40_000_000 }).metadata();
        } catch {
          res.status(400).json({ error: 'One or more files are not valid images. Please choose another set.' });
          return;
        }
        if (!metadata.width || !metadata.height || !['jpeg', 'png', 'webp'].includes(metadata.format || '')) {
          res.status(400).json({ error: 'Use JPEG, PNG, or WebP images for style references.' });
          return;
        }
        preparedImages.push(await sharp(file.buffer, { limitInputPixels: 40_000_000 })
          .rotate()
          .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 92, progressive: true, mozjpeg: true })
          .toBuffer());
      }

      const uploadedAssets: Array<{ url: string; path: string }> = [];
      try {
        for (const image of preparedImages) {
          uploadedAssets.push(await uploadImage(
            'marketplace',
            'style-references',
            `style-${randomUUID()}.jpg`,
            image,
            'image/jpeg',
          ));
        }
        const references = await createMarketplaceStyleReferences(
          req.authUser!.uid,
          uploadedAssets.map(asset => ({ imageUrl: asset.url, storagePath: asset.path })),
        );
        res.status(201).json(references.map(reference => ({
          id: String(reference.id),
          imageUrl: String(reference.image_url),
          createdAt: String(reference.created_at),
        })));
      } catch (error) {
        const cleanupResults = await Promise.allSettled(uploadedAssets.map(asset => deleteUpload(asset.path)));
        cleanupResults.forEach(result => {
          if (result.status === 'rejected') console.error('Style reference upload cleanup failed.', result.reason);
        });
        throw error;
      }
    } catch (error) {
      console.error('Admin style reference upload failed.', error);
      res.status(500).json({ error: 'The style reference images could not be saved.' });
    }
  },
);

app.delete('/api/admin/style-references/:referenceId', requireAuth, requireActiveAccount, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const referenceId = String(req.params.referenceId || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(referenceId)) {
    res.status(400).json({ error: 'Choose a valid style reference to remove.' });
    return;
  }

  const storagePath = await getMarketplaceStyleReferenceStoragePath(referenceId);
  if (!storagePath) {
    res.status(404).json({ error: 'This style reference could not be found.' });
    return;
  }
  try {
    await deleteUpload(storagePath);
  } catch (error) {
    console.error('Style reference image cleanup failed.', error);
    res.status(500).json({ error: 'The style reference was not removed because its stored image could not be cleaned up.' });
    return;
  }
  const deletedStoragePath = await deleteMarketplaceStyleReference(referenceId);
  if (!deletedStoragePath) {
    res.status(404).json({ error: 'This style reference was already removed.' });
    return;
  }
  res.status(204).send();
});

app.post('/api/seller-collections', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const profile = await readProfile(req.authUser!.uid);
  if (profile?.role !== 'tailor' && profile?.role !== 'fabric_seller') {
    res.status(403).json({ error: 'Only tailor and fabric seller accounts can publish collections.' });
    return;
  }
  if (profile.isBlocked === true) {
    res.status(403).json({ error: 'Blocked seller accounts cannot publish collections.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 1000) : '';
  const imageUrls = Array.isArray(req.body?.imageUrls)
    ? req.body.imageUrls.filter((value: unknown): value is string => typeof value === 'string' && /^https:\/\//i.test(value)).slice(0, 12)
    : [];
  if (!title || imageUrls.length === 0) {
    res.status(400).json({ error: 'A collection title and at least one valid HTTPS image URL are required.' });
    return;
  }

  const existingCollections = supabaseDataEnabled
    ? await getSellerCollections(req.authUser!.uid)
    : (await firestore.collection('profiles').doc(req.authUser!.uid).collection('sellerCollections').get()).docs;
  if (existingCollections.length >= 30) {
    res.status(403).json({ error: 'Your account has reached its 30-collection limit.' });
    return;
  }

  if (supabaseDataEnabled) {
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for collection creation.');
    const { data: collectionId, error } = await supabase.rpc('create_merchant_collection', {
      p_user_id: req.authUser!.uid,
      p_title: title,
      p_description: description,
      p_image_urls: imageUrls,
      p_idempotency_key: getIdempotencyKey(req, 'collection-create'),
    });
    if (error) {
      console.error('Credit-priced collection creation failed.', error);
      res.status(merchantCreditErrorStatus(error)).json({ error: 'The collection could not be published with your available credits.' });
      return;
    }
    const collection = (await getSellerCollections(req.authUser!.uid)).find(item => String(item.id) === String(collectionId));
    if (!collection) throw new Error('The credit-priced collection was created but could not be loaded.');
    await recordSiteActivity({
      eventType: 'collection_created',
      summary: 'Merchant created a collection.',
      actorId: req.authUser!.uid,
      metadata: { collectionId: String(collection.id), title },
    });
    res.status(201).json(snakeToCamel(collection));
    return;
  }

  const collection = await firestore.collection('profiles').doc(req.authUser!.uid)
    .collection('sellerCollections').add({
      sellerId: req.authUser!.uid,
      title,
      description,
      imageUrls,
      createdAt: new Date().toISOString(),
    });
  const saved = await collection.get();
  await recordSiteActivity({
    eventType: 'collection_created',
    summary: 'Merchant created a collection.',
    actorId: req.authUser!.uid,
    metadata: { collectionId: saved.id, title },
  });
  res.status(201).json({ id: saved.id, ...(saved.data() as Record<string, unknown>) });
});

app.delete('/api/seller-collections/:collectionId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const collectionId = String(req.params.collectionId || '').trim();
  if (!collectionId) {
    res.status(400).json({ error: 'A collection is required.' });
    return;
  }
  let collectionTitle = '';
  if (supabaseDataEnabled) {
    const collection = (await getSellerCollections(req.authUser!.uid)).find(item => String(item.id) === collectionId);
    collectionTitle = String(collection?.title || '');
    await deleteSellerCollection(req.authUser!.uid, collectionId);
  } else {
    const collectionRef = firestore.collection('profiles').doc(req.authUser!.uid).collection('sellerCollections').doc(collectionId);
    collectionTitle = String((await collectionRef.get()).data()?.title || '');
    await collectionRef.delete();
  }
  await recordSiteActivity({
    eventType: 'collection_deleted',
    summary: 'Merchant deleted a collection.',
    actorId: req.authUser!.uid,
    metadata: { collectionId, title: collectionTitle },
  });
  res.status(204).send();
});

app.delete('/api/push/subscribe', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token || token.length > 4096) {
    res.status(400).json({ error: 'A valid push subscription token is required.' });
    return;
  }

  if (supabaseDataEnabled) {
    try {
      const ownerId = await getPushTokenOwner(token);
      if (ownerId !== req.authUser!.uid) {
        res.status(403).json({ error: 'This push subscription belongs to another account.' });
        return;
      }
      await Promise.all([
        getMessaging().unsubscribeFromTopic(token, `user_${req.authUser!.uid}`).catch(() => undefined),
        getMessaging().unsubscribeFromTopic(token, 'marketplace_updates').catch(() => undefined),
      ]);
      await removePushToken(req.authUser!.uid, token);
      res.status(204).send();
    } catch (error) {
      console.error('Supabase push subscription removal failed.', error);
      res.status(503).json({ error: 'Push subscription could not be removed.' });
    }
    return;
  }
  const tokenRef = firestore.collection('pushTokens').doc(pushTokenDocumentId(token));
  const existing = await tokenRef.get();
  if (!existing.exists) {
    res.status(204).send();
    return;
  }
  if (existing.data()?.uid !== req.authUser!.uid) {
    res.status(403).json({ error: 'This push subscription belongs to another account.' });
    return;
  }
  await Promise.all([
    getMessaging().unsubscribeFromTopic(token, `user_${req.authUser!.uid}`).catch(() => undefined),
    getMessaging().unsubscribeFromTopic(token, 'marketplace_updates').catch(() => undefined),
    tokenRef.delete(),
  ]);
  res.status(204).send();
});

function storyThumbnailUrl(story: Record<string, unknown>) {
  const mediaUrl = String(story.media_url || '');
  const storedThumbnail = String(story.thumbnail_url || '');
  const mediaType = story.media_type === 'video' ? 'video' : 'image';
  const publicId = String(story.cloudinary_public_id || '');
  try {
    if (new URL(mediaUrl).hostname === 'res.cloudinary.com' && publicId.startsWith('stories/')) {
      return cloudinary.url(publicId, {
        secure: true,
        resource_type: mediaType,
        format: 'jpg',
        transformation: [{
          ...(mediaType === 'video' ? { start_offset: 0.5 } : {}),
          width: 480,
          height: 640,
          crop: 'limit',
          quality: 'auto:eco',
        }],
      });
    }
  } catch (error) {
    console.warn('Story thumbnail transform could not be generated.', { publicId, error });
  }
  return storedThumbnail || mediaUrl;
}

async function removeStoryMedia(story: Record<string, unknown>) {
  const mediaUrl = String(story.media_url || '');
  const publicId = String(story.cloudinary_public_id || '');
  const ownerId = String(story.tailor_id || story.tailorId || '');
  if (!publicId || publicId.includes('..') || !ownerId || !publicId.startsWith(`stories/${ownerId}/`)) {
    throw new Error('Story storage path is invalid; cleanup was not attempted.');
  }
  let isCloudinaryAsset = false;
  try {
    isCloudinaryAsset = new URL(mediaUrl).hostname === 'res.cloudinary.com';
  } catch {
    throw new Error('Story media URL is invalid; storage cleanup was not attempted.');
  }

  if (isCloudinaryAsset) {
    if (!cloudinaryConfigured) throw new Error('Cloudinary is not configured to remove this story asset.');
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: story.media_type === 'video' ? 'video' : 'image',
      invalidate: true,
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(`Cloudinary did not confirm story cleanup (${result.result}).`);
    }
    return;
  }

  await deleteUpload(publicId);
  if (story.media_type !== 'video' && /\.jpe?g$/i.test(publicId)) {
    await deleteUpload(publicId.replace(/\.jpe?g$/i, '-thumb.jpg'));
  }
}

function uploadCompressedStoryToCloudinary(buffer: Buffer, userId: string, mediaType: 'image' | 'video') {
  return new Promise<{ url: string; publicId: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: mediaType,
      folder: `stories/${userId}`,
      public_id: `story-${randomUUID()}`,
      transformation: [{
        ...(mediaType === 'image' ? { width: 2048, height: 2048 } : { width: 1080, height: 1920 }),
        crop: 'limit',
        quality: 'auto:good',
        format: mediaType === 'image' ? 'jpg' : 'mp4',
        ...(mediaType === 'video' ? { video_codec: 'auto' } : {}),
      }],
    }, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      if (!result?.secure_url || !result.public_id) {
        reject(new Error('Cloudinary returned incomplete story upload data.'));
        return;
      }
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

function canPublishStory(profile: ProfileRecord | null) {
  return profile?.role === 'admin'
    || ['tailor', 'fabric_seller'].includes(String(profile?.role));
}

let expiredStoryCleanupRunning = false;
async function cleanupExpiredStories() {
  if (expiredStoryCleanupRunning) return;
  expiredStoryCleanupRunning = true;
  try {
    while (true) {
      const expired = await listExpiredStories();
      if (expired.length === 0) break;
      const cleanedIds: string[] = [];
      await Promise.all(expired.map(async story => {
        try {
          await removeStoryMedia(story);
          cleanedIds.push(String(story.id));
        } catch (error) {
          console.warn('Expired story media cleanup failed; record retained for retry.', {
            storyId: story.id,
            error,
          });
        }
      }));
      if (cleanedIds.length === 0) break;
      await deleteExpiredStoriesByIds(cleanedIds);
      for (const story of expired.filter(item => cleanedIds.includes(String(item.id)))) {
        await recordSiteActivity({
          eventType: 'story_expired_cleanup',
          summary: 'Expired story media was removed from Cloudinary and the site.',
          actorId: null,
          targetUserId: String(story.tailor_id),
          metadata: { mediaType: String(story.media_type || 'image') },
        });
      }
    }
  } finally {
    expiredStoryCleanupRunning = false;
  }
}

let expiredInboxCleanupRunning = false;
async function cleanupExpiredInboxRecords() {
  if (expiredInboxCleanupRunning) return;
  expiredInboxCleanupRunning = true;
  try {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    await deleteInboxRecordsOlderThan(cutoff);
  } finally {
    expiredInboxCleanupRunning = false;
  }
}

function unrefTimer(timer: ReturnType<typeof setInterval>) {
  const timerObject: unknown = timer;
  if (typeof timerObject === 'object' && timerObject && 'unref' in timerObject) {
    const unref = (timerObject as { unref?: unknown }).unref;
    if (typeof unref === 'function') unref.call(timerObject);
  }
}

app.get('/api/stories', async (req: AuthenticatedRequest, res) => {
  res.set('Cache-Control', 'private, no-store, max-age=0');
  try {
    await refreshActiveAdminIdentityValues();
    try {
      await cleanupExpiredStories();
    } catch (error) {
      console.warn('Expired story lookup failed', error);
    }
    const stories = (await listActiveStories()).filter(story =>
      isPublicProfileVisible((story.author || {}) as Record<string, unknown>));
    const counts = await getStoryCounts(stories.map(story => String(story.id)), req.authUser?.uid);
    res.json(stories.map(story => ({
      id: String(story.id),
      tailorId: String(story.tailor_id),
      mediaUrl: String(story.media_url),
      thumbnailUrl: storyThumbnailUrl(story),
      mediaType: story.media_type === 'video' ? 'video' : 'image',
      cloudinaryPublicId: String(story.cloudinary_public_id),
      createdAt: String(story.created_at),
      expiresAt: String(story.expires_at),
      caption: String(story.caption || ''),
      viewCount: counts.get(String(story.id))?.viewCount ?? (Number(story.view_count) || 0),
      likeCount: counts.get(String(story.id))?.likeCount ?? (Number(story.like_count) || 0),
      likedByViewer: counts.get(String(story.id))?.likedByViewer ?? false,
    })));
  } catch (error) {
    console.error('Story list failed', error);
    res.status(500).json({ error: 'Stories could not be loaded.' });
  }
});

app.post('/api/stories', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const mediaUrl = String(req.body?.mediaUrl || '').trim();
  const thumbnailUrl = String(req.body?.thumbnailUrl || mediaUrl).trim();
  const publicId = String(req.body?.cloudinaryPublicId || '').trim();
  const mediaType = req.body?.mediaType === 'video' ? 'video' : 'image';
  if (!mediaUrl || !publicId || !publicId.startsWith(`stories/${req.authUser!.uid}/`) || !/^https?:\/\//i.test(mediaUrl)) {
    res.status(400).json({ error: 'Upload a photo or video story first.' });
    return;
  }
  if (!/^https?:\/\//i.test(thumbnailUrl)) {
    res.status(400).json({ error: 'The story thumbnail URL is invalid.' });
    return;
  }
  try {
    const profile = await readProfile(req.authUser!.uid);
    if (!canPublishStory(profile)) {
      res.status(403).json({ error: 'Only an admin or active promoted merchant can add a story.' });
      return;
    }
    let story: Record<string, unknown> | undefined;
    if (profile?.role === 'admin') {
      const createdStory = await createStory({
        tailor_id: req.authUser!.uid,
        media_url: mediaUrl,
        thumbnail_url: thumbnailUrl,
        media_type: mediaType,
        cloudinary_public_id: publicId,
        caption: String(req.body?.caption || '').trim().slice(0, 280),
      });
      story = createdStory;
    } else {
      const supabase = paystackSupabase();
      if (!supabase) throw new Error('Supabase is required for story creation.');
      const { data: storyId, error } = await supabase.rpc('create_merchant_story', {
        p_user_id: req.authUser!.uid,
        p_media_url: mediaUrl,
        p_thumbnail_url: thumbnailUrl,
        p_media_type: mediaType,
        p_cloudinary_public_id: publicId,
        p_caption: String(req.body?.caption || '').trim().slice(0, 280),
        p_idempotency_key: getIdempotencyKey(req, 'story-create'),
      });
      if (error) {
        console.error('Credit-priced story creation failed.', error);
        res.status(merchantCreditErrorStatus(error)).json({ error: 'The story could not be published with your available credits.' });
        return;
      }
      story = (await listActiveStories()).find(item => String(item.id) === String(storyId));
    }
    if (!story) throw new Error('The story was created but could not be loaded.');
    await recordSiteActivity({
      eventType: 'story_created',
      summary: 'Merchant published a 24-hour story.',
      actorId: req.authUser!.uid,
      metadata: { mediaType },
    });
    res.status(201).json({
      id: String(story.id),
      tailorId: String(story.tailor_id),
      mediaUrl: String(story.media_url),
      thumbnailUrl: storyThumbnailUrl(story),
      mediaType: story.media_type === 'video' ? 'video' : 'image',
      cloudinaryPublicId: String(story.cloudinary_public_id),
      createdAt: String(story.created_at),
      expiresAt: String(story.expires_at),
      caption: String(story.caption || ''),
      viewCount: Number(story.view_count) || 0,
      likeCount: Number(story.like_count) || 0,
    });
  } catch (error) {
    const details = error && typeof error === 'object' ? error as { code?: unknown; details?: unknown; hint?: unknown; message?: unknown } : {};
    console.error('Story upload failed', {
      message: details.message || error,
      code: details.code,
      details: details.details,
      hint: details.hint,
      tailorId: req.authUser!.uid,
    });
    res.status(500).json({ error: 'The story could not be published.' });
  }
});

app.post('/api/stories/:storyId/view', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  try {
    const stories = await listActiveStories();
    const story = stories.find(item => String(item.id) === String(req.params.storyId));
    const viewCount = await recordStoryView(String(req.params.storyId), req.authUser!.uid);
    if (story) {
      await recordSiteActivity({
        eventType: 'story_viewed',
        summary: 'Merchant story viewed.',
        actorId: req.authUser!.uid,
        targetUserId: String(story.tailor_id),
      });
    }
    res.json({ viewCount });
  } catch (error) {
    console.error('Story view failed', error);
    res.status(500).json({ error: 'The story view could not be recorded.' });
  }
});

app.post('/api/stories/:storyId/like', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  try {
    const stories = await listActiveStories();
    const story = stories.find(item => String(item.id) === String(req.params.storyId));
    const result = await toggleStoryLike(String(req.params.storyId), req.authUser!.uid);
    if (story) {
      await recordSiteActivity({
        eventType: result.isLiked ? 'story_liked' : 'story_unliked',
        summary: result.isLiked ? 'Merchant story liked.' : 'Merchant story like removed.',
        actorId: req.authUser!.uid,
        targetUserId: String(story.tailor_id),
      });
    }
    res.json(result);
  } catch (error) {
    console.error('Story like failed', error);
    res.status(500).json({ error: 'The story reaction could not be updated.' });
  }
});

app.delete('/api/stories/upload', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const mediaUrl = String(req.body?.mediaUrl || '').trim();
  const publicId = String(req.body?.cloudinaryPublicId || '').trim();
  const mediaType = req.body?.mediaType === 'video' ? 'video' : 'image';
  const ownerId = req.authUser!.uid;
  if (!mediaUrl || !publicId || !publicId.startsWith(`stories/${ownerId}/`)) {
    res.status(400).json({ error: 'The uploaded story media is invalid.' });
    return;
  }
  try {
    const activeStories = await listActiveStories();
    if (!activeStories.some(story => String(story.cloudinary_public_id) === publicId)) {
      await removeStoryMedia({
        media_url: mediaUrl,
        cloudinary_public_id: publicId,
        media_type: mediaType,
        tailor_id: ownerId,
      });
      await recordSiteActivity({
        eventType: 'story_upload_discarded',
        summary: 'Unpublished story media removed from storage.',
        actorId: ownerId,
        metadata: { mediaType },
      });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Unpublished story media cleanup failed.', { publicId, error });
    res.status(500).json({ error: 'The uploaded media could not be removed. Please try again.' });
  }
});

app.delete('/api/stories/:storyId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  try {
    const story = await listActiveStories();
    const target = story.find(item => String(item.id) === String(req.params.storyId));
    if (!target) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    if (String(target.tailor_id) !== req.authUser!.uid && !req.authUser!.admin) {
      res.status(403).json({ error: 'You cannot delete this story.' });
      return;
    }
    await removeStoryMedia(target);
    const deleted = await deleteStory(String(req.params.storyId), String(target.tailor_id));
    if (!deleted) throw new Error('Story record was not deleted after media cleanup.');
    await recordSiteActivity({
      eventType: 'story_deleted',
      summary: 'Merchant story and its Cloudinary media were deleted.',
      actorId: req.authUser!.uid,
      targetUserId: String(target.tailor_id),
    });
    res.status(204).send();
  } catch (error) {
    console.error('Story delete failed', error);
    res.status(500).json({ error: 'The story could not be removed.' });
  }
});

app.post('/api/upload', requireAuth, requireActiveAccount, requireAbuseLimit('image_upload'), upload.single('image'), async (req: AuthenticatedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No image file was provided.' });
    return;
  }

  const requestedFolder = String(req.body?.folder || 'atelier');
  const safeFolder = ['profiles', 'posts', 'atelier', 'stories'].includes(requestedFolder) ? requestedFolder : 'atelier';
  const detectedImageMime = detectImageMime(req.file.buffer);
  const detectedVideoMime = detectVideoMime(req.file.buffer);
  const declaredMime = req.file.mimetype.toLowerCase();
  const isVideo = declaredMime.startsWith('video/') || detectedVideoMime !== null;

  if (isVideo && safeFolder !== 'stories') {
    res.status(400).json({ error: 'Video uploads are only supported for stories.' });
    return;
  }
  const fileSizeLimit = safeFolder === 'stories'
    ? (isVideo ? MAX_STORY_VIDEO_UPLOAD_BYTES : MAX_STORY_IMAGE_UPLOAD_BYTES)
    : MAX_IMAGE_UPLOAD_BYTES;
  if (req.file.size > fileSizeLimit) {
    res.status(413).json({
      error: safeFolder === 'stories' && isVideo
        ? 'Story videos must be 5 MB or smaller.'
        : safeFolder === 'stories'
          ? 'Story photos must be 3 MB or smaller.'
          : 'Images must be 3 MB or smaller.',
    });
    return;
  }
  if (safeFolder === 'posts') {
    if (req.authUser?.blocked) {
      res.status(403).json({ error: 'Blocked accounts cannot upload listing images.' });
      return;
    }
    const profile = await readProfile(req.authUser!.uid);
    if (profile?.role !== 'tailor' && profile?.role !== 'fabric_seller') {
      res.status(403).json({ error: 'Only active sellers can upload listing images.' });
      return;
    }
  }
  if (safeFolder === 'stories') {
    const profile = await readProfile(req.authUser!.uid);
    if (!canPublishStory(profile)) {
      res.status(403).json({ error: 'Only an admin or active promoted merchant can upload a story.' });
      return;
    }
  }
  if (!cloudinaryConfigured) {
    res.status(503).json({ error: 'Media uploads are temporarily unavailable. Please try again later.' });
    return;
  }

  try {
    if (safeFolder === 'stories' && (['image/heic', 'image/heif'].includes(declaredMime) || ['image/heic', 'image/heif'].includes(detectedImageMime || ''))) {
      if (!['image/heic', 'image/heif'].includes(detectedImageMime || '')) {
        res.status(400).json({ error: 'The uploaded file is not a valid HEIC/HEIF image.' });
        return;
      }
      if (!cloudinaryConfigured) {
        res.status(415).json({ error: 'HEIC photos need Cloudinary processing. Choose a JPEG or PNG photo instead.' });
        return;
      }
      const uploaded = await uploadCompressedStoryToCloudinary(req.file.buffer, req.authUser!.uid, 'image');
      res.status(201).json({ url: uploaded.url, thumbnailUrl: uploaded.url, publicId: uploaded.publicId, mediaType: 'image', mimeType: 'image/jpeg' });
      return;
    }
    if (safeFolder === 'stories' && isVideo) {
      const allowedVideoMimes = ['video/mp4', 'video/webm', 'video/quicktime'];
      if (!detectedVideoMime || !allowedVideoMimes.includes(detectedVideoMime)) {
        res.status(400).json({ error: 'Upload a valid MP4, WebM, or MOV video up to 5 MB.' });
        return;
      }
      if (declaredMime.startsWith('video/') && !allowedVideoMimes.includes(declaredMime)) {
        res.status(400).json({ error: 'Upload an MP4, WebM, or MOV video up to 5 MB.' });
        return;
      }
      if (cloudinaryConfigured) {
        const uploaded = await uploadCompressedStoryToCloudinary(req.file.buffer, req.authUser!.uid, 'video');
        res.status(201).json({ url: uploaded.url, thumbnailUrl: uploaded.url, publicId: uploaded.publicId, mediaType: 'video', mimeType: detectedVideoMime });
        return;
      }
      res.status(503).json({ error: 'Story video compression is temporarily unavailable. Please try again later.' });
      return;
    }

    const allowedImageMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!detectedImageMime || !allowedImageMimes.includes(detectedImageMime)) {
      res.status(400).json({ error: 'Upload a valid JPEG, PNG, WebP, or GIF image.' });
      return;
    }

    const metadata = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).metadata();
    if (!metadata.width || !metadata.height || !['jpeg', 'png', 'webp', 'gif'].includes(metadata.format || '')) {
      res.status(400).json({ error: 'Upload a valid JPEG, PNG, WebP, or GIF image.' });
      return;
    }
    if (safeFolder === 'stories' && cloudinaryConfigured) {
      const storyImageBuffer = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 86, progressive: true, mozjpeg: true })
        .toBuffer();
      const uploaded = await uploadCompressedStoryToCloudinary(storyImageBuffer, req.authUser!.uid, 'image');
      res.status(201).json({ url: uploaded.url, thumbnailUrl: uploaded.url, publicId: uploaded.publicId, mediaType: 'image', mimeType: 'image/jpeg' });
      return;
    }
    const imagePipeline = () => sharp(req.file!.buffer, { limitInputPixels: 40_000_000 }).rotate();
    const [optimizedBuffer, thumbnailBuffer] = await Promise.all([
      imagePipeline()
        .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 92, progressive: true, mozjpeg: true })
        .toBuffer(),
      imagePipeline()
        .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 86, progressive: true, mozjpeg: true })
        .toBuffer(),
    ]);

    const fileName = `v1-${createHash('sha256').update(req.file.buffer).digest('hex')}`;
    const optimizedMetadata = await sharp(optimizedBuffer).metadata();
    const [original, thumbnail] = await Promise.all([
      uploadImage(req.authUser!.uid, safeFolder, `${fileName}.jpg`, optimizedBuffer, 'image/jpeg'),
      uploadImage(req.authUser!.uid, safeFolder, `${fileName}-thumb.jpg`, thumbnailBuffer, 'image/jpeg'),
    ]);
    res.status(201).json({
      url: original.url,
      thumbnailUrl: thumbnail.url,
      publicId: original.path,
      mediaType: 'image',
      width: optimizedMetadata.width,
      height: optimizedMetadata.height,
      mimeType: 'image/jpeg',
    });
  } catch (error) {
    console.error('Media upload failed', error);
    if (error instanceof Error && /unsupported image format|input buffer contains unsupported image format/i.test(error.message)) {
      res.status(400).json({ error: 'The uploaded file is not a supported image.' });
      return;
    }
    res.status(500).json({ error: 'Image upload failed on the server.' });
  }
});

app.delete('/api/uploads/listing-image', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const ownerId = req.authUser!.uid;
  const urls = [req.body?.url, req.body?.thumbnailUrl].filter((value): value is string => typeof value === 'string');
  if (!urls.some(url => isOwnedCloudinaryImageUrl(url, ownerId))) {
    res.status(400).json({ error: 'Choose a listing image uploaded to your account.' });
    return;
  }
  try {
    const publicIds = getListingMediaPublicIds(urls, ownerId);
    await deleteUnreferencedListingMedia(ownerId, publicIds);
    invalidatePublicCaches();
    res.json({ ok: true });
  } catch (error) {
    console.error('Unattached listing image cleanup failed.', error);
    res.status(503).json({ error: 'The image could not be removed from storage. Please try again.' });
  }
});

app.get('/api/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  let profile = await readProfile(req.authUser!.uid);
  if (!profile) {
    const email = req.authUser!.email || '';
    const metadata = req.authUser!.userMetadata || {};
    const metadataText = (key: string, maxLength: number) => typeof metadata[key] === 'string'
      ? (metadata[key] as string).trim().slice(0, maxLength)
      : '';
    const metadataLocation = metadata.location && typeof metadata.location === 'object' && !Array.isArray(metadata.location)
      ? metadata.location as Record<string, unknown>
      : {};
    const metadataLocationText = (key: string, maxLength: number) => typeof metadataLocation[key] === 'string'
      ? (metadataLocation[key] as string).trim().slice(0, maxLength)
      : '';
    const latitude = metadataLocation.lat;
    const longitude = metadataLocation.lng;
    const location = {
      country: metadataLocationText('country', 100),
      countryCode: metadataLocationText('countryCode', 8),
      currency: metadataLocationText('currency', 8),
      state: metadataLocationText('state', 100),
      city: metadataLocationText('city', 100),
      ...(typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 ? { lat: latitude } : {}),
      ...(typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 ? { lng: longitude } : {}),
    };
    const role = metadata.role === 'tailor' || metadata.role === 'fabric_seller'
      ? metadata.role
      : 'buyer';
    profile = await upsertProfile(req.authUser!.uid, {
      id: req.authUser!.uid,
      email,
      name: metadataText('name', 120) || req.authUser!.name || email.split('@')[0] || 'Atelier Member',
      role: req.authUser!.admin ? 'admin' : role,
      phone: metadataText('phone', 40),
      countryCode: metadataText('countryCode', 8),
      location,
      whatsappNumber: metadataText('whatsappNumber', 40),
      shopName: metadataText('shopName', 120),
      bio: metadataText('bio', 1000),
      handle: metadataText('handle', 60) || `@${(email.split('@')[0] || 'atelier_member').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
      avatarUrl: req.authUser!.avatarUrl || '',
      isSuperAdmin: email.trim().toLowerCase() === 'fountainsdata234@gmail.com',
    });
  }
  res.json({ id: req.authUser!.uid, ...snakeToCamel(profile) });
});

app.get('/api/notifications', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    res.json(snakeToCamel(await getNotifications(req.authUser!.uid)));
    return;
  }
  const snapshot = await firestore.collection('profiles').doc(req.authUser!.uid)
    .collection('notifications').orderBy('createdAt', 'desc').limit(100).get();
  res.json(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) })));
});

app.get('/api/inbox/unread-count', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    res.json({ count: await getUnreadInboxCount(req.authUser!.uid) });
    return;
  }
  const [messages, notifications] = await Promise.all([
    firestore.collection('messages')
      .where('recipientId', '==', req.authUser!.uid)
      .where('isRead', '==', false)
      .count()
      .get(),
    firestore.collection('profiles').doc(req.authUser!.uid)
      .collection('notifications')
      .where('isRead', '==', false)
      .count()
      .get(),
  ]);
  res.json({ count: messages.data().count + notifications.data().count });
});

app.post('/api/notifications/read', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    await markNotificationsRead(req.authUser!.uid);
  } else {
    const snapshot = await firestore.collection('profiles').doc(req.authUser!.uid)
      .collection('notifications').where('isRead', '==', false).limit(500).get();
    if (!snapshot.empty) {
      const batch = firestore.batch();
      snapshot.docs.forEach(doc => batch.update(doc.ref, { isRead: true }));
      await batch.commit();
    }
  }
  res.status(204).send();
});

async function createWarningNotification(userId: string, userName: string, warningNote: string) {
  const createdAt = new Date().toISOString();
  const notification = {
    title: 'Account warning',
    body: `An administrator has issued an account warning to ${userName}. ${warningNote}`,
    type: 'system',
    createdAt,
    isRead: false,
    actionUrl: '/profile',
  };
  if (supabaseDataEnabled) {
    await createNotifications([{
      user_id: userId,
      title: notification.title,
      body: notification.body,
      type: notification.type,
      created_at: notification.createdAt,
      is_read: notification.isRead,
      action_url: notification.actionUrl,
    }]);
    return;
  }
  await firestore.collection('profiles').doc(userId).collection('notifications').add({
    userId,
    ...notification,
  });
}

app.get('/api/promo-plans', async (_req, res) => {
  if (supabaseDataEnabled) {
    res.json(await getPromoPlansData());
    return;
  }
  const snapshot = await firestore.collection('settings').doc('promoPlans').get();
  res.json(snapshot.exists && Array.isArray(snapshot.data()?.plans) ? snapshot.data()?.plans : []);
});

app.post('/api/paystack/initialize', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) {
    res.status(503).json({ error: 'Online payments are temporarily unavailable.' });
    return;
  }
  const planId = String(req.body?.planId || '').trim().toLowerCase();
  const plan = PAYSTACK_PLANS[planId as keyof typeof PAYSTACK_PLANS];
  if (!plan) {
    res.status(400).json({ error: 'Please select a valid premium plan.' });
    return;
  }
  const supabase = paystackSupabase();
  if (!supabase) {
    res.status(503).json({ error: 'Payment records are temporarily unavailable.' });
    return;
  }
  const reference = `FABS-${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`;
  const profileResult = await supabase.from('profiles').select('email').eq('id', req.authUser!.uid).maybeSingle();
  const email = String(profileResult.data?.email || req.authUser!.email || '').trim();
  if (!email) {
    res.status(400).json({ error: 'A valid account email is required for payment.' });
    return;
  }
  const checkout = calculatePaystackCheckoutBreakdown(plan.amount);
  if (!checkout) {
    res.status(503).json({ error: 'The promotion payment amount is invalid.' });
    return;
  }
  const { error: insertError } = await supabase.from('premium_payments').insert({
    reference,
    user_id: req.authUser!.uid,
    plan_id: planId,
    amount: plan.amount,
    charge_amount: checkout.chargeAmountKobo,
    fee_amount: checkout.feeKobo,
    currency: 'NGN',
    status: 'pending',
    email,
  });
  if (insertError) {
    console.error('Unable to create payment record.', insertError);
    res.status(503).json({ error: 'Payment could not be started. Please try again.' });
    return;
  }

  const callbackUrl = process.env.PAYSTACK_CALLBACK_URL || 'https://www.fabsattire.com/premium/verify';
  let paystackResponse: globalThis.Response;
  try {
    paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      amount: checkout.chargeAmountKobo,
      currency: 'NGN',
      reference,
      callback_url: callbackUrl,
      metadata: {
        user_id: req.authUser!.uid,
        plan_id: planId,
        net_amount_kobo: plan.amount,
        paystack_fee_kobo: checkout.feeKobo,
      },
    }),
    signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error('Paystack checkout initialization failed.', error instanceof Error ? error.message : error);
    await supabase.from('premium_payments').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('reference', reference);
    res.status(503).json({ error: 'Payment provider is temporarily unavailable. Please try again.' });
    return;
  }
  let paystack: { status?: boolean; message?: string; data?: { authorization_url?: string } };
  try {
    paystack = await paystackResponse.json() as { status?: boolean; message?: string; data?: { authorization_url?: string } };
  } catch (error) {
    console.error('Paystack returned an invalid checkout response.', error instanceof Error ? error.message : error);
    await supabase.from('premium_payments').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('reference', reference);
    res.status(503).json({ error: 'Payment provider could not start checkout. Please try again.' });
    return;
  }
  if (!paystackResponse.ok || !paystack.status || !paystack.data?.authorization_url) {
    await supabase.from('premium_payments').update({ status: 'failed', updated_at: new Date().toISOString() }).eq('reference', reference);
    console.error('Paystack checkout rejected.', { status: paystackResponse.status, message: paystack.message || 'No provider message' });
    res.status(503).json({ error: paystack.message || 'Payment provider could not start checkout.' });
    return;
  }
  try {
    await recordSiteActivity({
      eventType: 'premium_checkout_started',
      summary: 'Merchant started premium promotion checkout.',
      actorId: req.authUser!.uid,
      metadata: {
        planId,
        amount: checkout.chargeAmountKobo,
        netAmount: plan.amount,
        feeAmount: checkout.feeKobo,
        currency: 'NGN',
      },
    });
  } catch (error) {
    console.error('Premium checkout started but its activity event could not be recorded.', error);
  }
  res.json({
    authorizationUrl: paystack.data.authorization_url,
    reference,
    netAmountNgn: plan.amount / 100,
    feeNgn: checkout.feeKobo / 100,
    chargeAmountNgn: checkout.chargeAmountKobo / 100,
  });
});

app.get('/api/paystack/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const reference = String(req.query.reference || '').trim().slice(0, 100);
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const supabase = paystackSupabase();
  if (!reference) {
    res.status(400).json({ error: 'A valid payment reference is required.' });
    return;
  }
  if (!secret || !supabase) {
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  const { data: payment, error: paymentError } = await supabase.from('premium_payments')
    .select('user_id,plan_id,amount,charge_amount,fee_amount,currency,status,expires_at')
    .eq('reference', reference)
    .maybeSingle();
  if (paymentError) {
    console.error('Promotion payment record could not be loaded for verification.', paymentError);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  if (!payment || payment.user_id !== req.authUser!.uid) {
    res.status(404).json({ error: 'This payment does not belong to your account.' });
    return;
  }
  if (payment.status === 'successful') {
    try {
      const promotion = await getAuthorPromotionState(payment.user_id);
      res.json({ status: 'successful', ...promotion });
    } catch (error) {
      console.error('Current promotion status could not be loaded after payment verification.', error);
      res.status(503).json({ error: 'Promotion status is temporarily unavailable.' });
    }
    return;
  }
  if (payment.status === 'refunded' || payment.status === 'failed') {
    res.status(400).json({ error: 'This promotion payment cannot be activated.' });
    return;
  }

  let providerResponse: globalThis.Response;
  let provider: { status?: boolean; data?: { reference?: string; status?: string; amount?: number; currency?: string } };
  try {
    providerResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(15_000),
    });
    provider = await providerResponse.json() as typeof provider;
  } catch (error) {
    console.error('Promotion payment verification request failed.', error instanceof Error ? error.message : error);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  const providerData = provider.data;
  if (!providerResponse.ok || !provider.status || providerData?.status !== 'success') {
    res.json({ status: 'pending' });
    return;
  }
  if (
    providerData.reference !== reference
    || (payment.charge_amount ?? payment.amount) !== providerData.amount
    || payment.currency !== String(providerData.currency || '').toUpperCase()
  ) {
    res.status(400).json({ error: 'The payment amount or reference does not match this checkout.' });
    return;
  }
  try {
    const activated = await activatePaystackPayment(reference, provider.data as Record<string, unknown>);
    if (!activated) {
      res.status(409).json({ error: 'This promotion payment could not be activated.' });
      return;
    }
    res.json({
      status: 'successful',
      isPromoted: activated.is_promoted,
      expiresAt: activated.expires_at,
    });
  } catch (error) {
    console.error('Promotion payment activation failed.', error);
    res.status(503).json({ error: 'Promotion activation is temporarily unavailable. Please check again shortly.' });
  }
});

app.get('/api/post-slots/usage', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await getPostSlotUsage(req.authUser!.uid));
  } catch (error) {
    console.error('Post slot usage could not be loaded.', error);
    res.status(503).json({ error: 'Post slot usage is temporarily unavailable.' });
  }
});

app.get('/api/merchant-credits', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.set('Cache-Control', 'private, no-store, max-age=0');
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.slice(0, 512) : undefined;
    if (cursor && !decodeCreditHistoryCursor(cursor)) {
      res.status(400).json({ error: 'The wallet history cursor is invalid.' });
      return;
    }
    res.json(await getMerchantCreditSnapshot(req.authUser!.uid, cursor));
  } catch (error) {
    console.error('Merchant credit wallet could not be loaded.', error);
    res.status(503).json({ error: 'Your credit wallet is temporarily unavailable.' });
  }
});

app.post('/api/merchant-credits/purchases/initialize', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const supabase = paystackSupabase();
  const packageKey = String(req.body?.packageId || '').trim().slice(0, 80);
  if (!secret || !supabase) {
    res.status(503).json({ error: 'Credit purchases are temporarily unavailable.' });
    return;
  }
  if (!packageKey) {
    res.status(400).json({ error: 'Choose a valid credit package.' });
    return;
  }
  const profile = await readProfile(req.authUser!.uid);
  if (!profile || !['tailor', 'fabric_seller'].includes(String(profile.role))) {
    res.status(403).json({ error: 'Only merchant accounts can purchase credits.' });
    return;
  }
  const { data: creditPackage, error: packageError } = await supabase
    .from('merchant_credit_packages')
    .select('package_key,price_kobo,credits,currency')
    .eq('package_key', packageKey)
    .eq('active', true)
    .maybeSingle();
  if (packageError) {
    console.error('Credit package could not be loaded.', packageError);
    res.status(503).json({ error: 'Credit packages are temporarily unavailable.' });
    return;
  }
  if (!creditPackage) {
    res.status(400).json({ error: 'That credit package is not currently available.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'payment_initialize')) return;
  const email = String(profile.email || req.authUser!.email || '').trim();
  if (!email) {
    res.status(400).json({ error: 'A valid account email is required for payment.' });
    return;
  }
  const checkout = calculatePaystackCheckoutBreakdown(Number(creditPackage.price_kobo));
  if (!checkout) {
    res.status(503).json({ error: 'The credit package payment amount is invalid.' });
    return;
  }

  const reference = `FABS-CREDITS-${randomUUID().replace(/-/g, '').slice(0, 18).toUpperCase()}`;
  const { error: insertError } = await supabase.from('merchant_credit_purchases').insert({
    reference,
    user_id: req.authUser!.uid,
    package_key: creditPackage.package_key,
    amount_kobo: creditPackage.price_kobo,
    charge_amount_kobo: checkout.chargeAmountKobo,
    fee_kobo: checkout.feeKobo,
    currency: creditPackage.currency,
    credits: creditPackage.credits,
    status: 'pending',
    email,
  });
  if (insertError) {
    console.error('Credit purchase record could not be created.', insertError);
    res.status(503).json({ error: 'The credit purchase could not be started.' });
    return;
  }

  try {
    const providerResponse = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        amount: checkout.chargeAmountKobo,
        currency: creditPackage.currency,
        reference,
        callback_url: getPaystackCallbackUrl('credits'),
        metadata: {
          user_id: req.authUser!.uid,
          purchase: 'merchant_credits',
          package_key: creditPackage.package_key,
          credits: creditPackage.credits,
          net_amount_kobo: creditPackage.price_kobo,
          paystack_fee_kobo: checkout.feeKobo,
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const provider = await providerResponse.json() as { status?: boolean; message?: string; data?: { authorization_url?: string } };
    if (!providerResponse.ok || !provider.status || !provider.data?.authorization_url) {
      await supabase.from('merchant_credit_purchases')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('reference', reference);
      res.status(503).json({ error: provider.message || 'Payment provider could not start checkout.' });
      return;
    }
    res.json({
      authorizationUrl: provider.data.authorization_url,
      reference,
      netAmountNgn: Number(creditPackage.price_kobo) / 100,
      feeNgn: checkout.feeKobo / 100,
      chargeAmountNgn: checkout.chargeAmountKobo / 100,
    });
  } catch (error) {
    console.error('Credit purchase checkout initialization failed.', error instanceof Error ? error.message : error);
    await supabase.from('merchant_credit_purchases')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('reference', reference);
    res.status(503).json({ error: 'Payment provider is temporarily unavailable.' });
  }
});

app.get('/api/merchant-credits/purchases/verify', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const reference = String(req.query.reference || '').trim().slice(0, 100);
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const supabase = paystackSupabase();
  if (!reference || !secret || !supabase) {
    res.status(400).json({ error: 'A valid credit purchase reference is required.' });
    return;
  }
  const { data: payment, error: paymentError } = await supabase
    .from('merchant_credit_purchases')
    .select('user_id,package_key,amount_kobo,charge_amount_kobo,fee_kobo,currency,credits,status')
    .eq('reference', reference)
    .maybeSingle();
  if (paymentError) {
    console.error('Credit purchase could not be loaded for verification.', paymentError);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  if (!payment || payment.user_id !== req.authUser!.uid) {
    res.status(404).json({ error: 'This payment does not belong to your account.' });
    return;
  }
  if (payment.status === 'successful') {
    res.json({ status: 'successful', credits: Number(payment.credits), packageId: String(payment.package_key || '') });
    return;
  }
  if (payment.status === 'refunded' || payment.status === 'failed' || payment.status === 'abandoned') {
    res.status(400).json({ error: 'This credit purchase cannot be activated.' });
    return;
  }

  let providerResponse: globalThis.Response;
  let provider: { status?: boolean; data?: { reference?: string; status?: string; amount?: number; currency?: string } };
  try {
    providerResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(15_000),
    });
    provider = await providerResponse.json() as typeof provider;
  } catch (error) {
    console.error('Credit purchase verification request failed.', error instanceof Error ? error.message : error);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  const providerData = provider.data;
  if (!providerResponse.ok || !provider.status || providerData?.status !== 'success') {
    res.json({ status: 'pending' });
    return;
  }
  if (
    providerData.reference !== reference
    || (payment.charge_amount_kobo ?? payment.amount_kobo) !== providerData.amount
    || payment.currency !== String(providerData.currency || '').toUpperCase()
  ) {
    res.status(400).json({ error: 'The payment amount or reference does not match this checkout.' });
    return;
  }
  try {
    const { data, error } = await supabase.rpc('fulfill_merchant_credit_purchase', {
      p_reference: reference,
      p_provider_data: providerData,
    });
    if (error) throw error;
    res.json({
      status: 'successful',
      credits: Number((data as Record<string, unknown> | null)?.credits_granted || payment.credits),
      packageId: String(payment.package_key || ''),
    });
  } catch (error) {
    console.error('Credit purchase fulfillment failed.', error);
    res.status(merchantCreditErrorStatus(error)).json({ error: 'The credit purchase could not be activated.' });
  }
});

app.post('/api/merchant-credits/missions/:missionId/claim', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const missionId = String(req.params.missionId || '').trim().slice(0, 80);
  if (!missionId) {
    res.status(400).json({ error: 'A mission is required.' });
    return;
  }
  try {
    const snapshot = await getMerchantCreditSnapshot(req.authUser!.uid);
    const mission = snapshot.missions.find(item => item.id === missionId);
    if (!mission || mission.status === 'in_progress') {
      res.status(409).json({ error: 'This mission is not ready to claim.' });
      return;
    }
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for mission claims.');
    const { data, error } = await supabase.rpc('claim_merchant_mission_reward', {
      p_user_id: req.authUser!.uid,
      p_mission_key: missionId,
      p_idempotency_key: `mission-claim:${req.authUser!.uid}:${missionId}`,
    });
    if (error) throw error;
    res.json({
      creditsAwarded: Number((data as Record<string, unknown> | null)?.credits_awarded || mission.rewardCredits),
      alreadyClaimed: Boolean((data as Record<string, unknown> | null)?.already_claimed),
    });
  } catch (error) {
    console.error('Mission reward claim failed.', error);
    res.status(merchantCreditErrorStatus(error)).json({ error: 'The mission reward could not be claimed.' });
  }
});

app.post('/api/merchant-credits/actions/boost', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const postId = String(req.body?.postId || '').trim();
  if (!isUuid(postId)) {
    res.status(400).json({ error: 'A valid listing is required for a boost.' });
    return;
  }
  const listing = await getPost(postId);
  if (!listing || listing.author_id !== req.authUser!.uid) {
    res.status(404).json({ error: 'That listing does not belong to your merchant account.' });
    return;
  }
  try {
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for listing boosts.');
    const { data, error } = await supabase.rpc('boost_merchant_listing', {
      p_user_id: req.authUser!.uid,
      p_post_id: postId,
      p_idempotency_key: getIdempotencyKey(req, 'listing-boost'),
    });
    if (error) throw error;
    invalidatePublicCaches();
    res.json({ postId: String(data), boostedForHours: 24 });
  } catch (error) {
    console.error('Merchant listing boost failed.', error);
    res.status(merchantCreditErrorStatus(error)).json({ error: 'The listing could not be boosted with your available credits.' });
  }
});

app.post('/api/post-slots/initialize', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  res.status(410).json({
    code: 'LEGACY_POST_SLOT_PURCHASE_DISABLED',
    error: 'Post slots were replaced by merchant credits. Purchase a credit package instead.',
  });
});

app.get('/api/post-slots/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const reference = String(req.query.reference || '').trim().slice(0, 100);
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const supabase = paystackSupabase();
  if (!reference) {
    res.status(400).json({ error: 'A valid post slot payment reference is required.' });
    return;
  }
  if (!secret || !supabase) {
    res.status(503).json({ error: 'Post slot payment verification is temporarily unavailable.' });
    return;
  }
  const { data: payment, error: paymentError } = await supabase.from('post_slot_payments')
    .select('user_id,quantity,amount,currency,status')
    .eq('reference', reference)
    .maybeSingle();
  if (paymentError) {
    console.error('Post slot payment record could not be loaded for verification.', paymentError);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  if (!payment || payment.user_id !== req.authUser!.uid) {
    res.status(404).json({ error: 'This payment does not belong to your account.' });
    return;
  }
  if (payment.status === 'successful') {
    const usage = await getPostSlotUsage(req.authUser!.uid);
    res.json({ status: 'successful', purchasedSlots: usage.purchasedSlots, quantity: payment.quantity });
    return;
  }
  if (payment.status === 'refunded' || payment.status === 'failed') {
    res.status(400).json({ error: 'This post slot payment cannot be activated.' });
    return;
  }

  let providerResponse: globalThis.Response;
  let provider: { status?: boolean; data?: { reference?: string; status?: string; amount?: number; currency?: string } };
  try {
    providerResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(15_000),
    });
    provider = await providerResponse.json() as typeof provider;
  } catch (error) {
    console.error('Post slot payment verification request failed.', error instanceof Error ? error.message : error);
    res.status(503).json({ error: 'Payment verification is temporarily unavailable.' });
    return;
  }
  const providerData = provider.data;
  if (!providerResponse.ok || !provider.status || providerData?.status !== 'success') {
    res.json({ status: 'pending' });
    return;
  }
  if (
    providerData.reference !== reference
    || payment.amount !== providerData.amount
    || payment.currency !== String(providerData.currency || '').toUpperCase()
  ) {
    res.status(400).json({ error: 'The payment amount or reference does not match this checkout.' });
    return;
  }

  const activation = await activatePostSlotPayment(reference, providerData as Record<string, unknown>);
  if (!activation) {
    res.status(409).json({ error: 'The post slot payment could not be activated.' });
    return;
  }
  const usage = await getPostSlotUsage(req.authUser!.uid);
  res.json({ status: 'successful', purchasedSlots: usage.purchasedSlots, quantity: activation.quantity });
});

async function activateCollectionSlot(reference: string, providerData: Record<string, unknown> = {}) {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for collection slots.');
  const { data: payment, error } = await supabase.from('collection_slot_payments')
    .select('user_id,status,amount,currency')
    .eq('reference', reference)
    .maybeSingle();
  if (error) throw error;
  const purchasedSlots = await fulfillCollectionSlotPayment(
    (functionName: string, args: Record<string, unknown>) => supabase.rpc(functionName, args),
    reference,
    providerData,
  );
  if (payment && payment.status !== 'successful') {
    await recordSiteActivity({
      eventType: 'collection_slots_payment_successful',
      summary: 'Merchant collection-slot payment was successfully activated.',
      actorId: String(payment.user_id),
      metadata: {
        amount: Number(payment.amount),
        currency: String(payment.currency || 'NGN'),
        purchasedSlots,
      },
    });
  }
  return purchasedSlots;
}

app.post('/api/collection-slots/initialize', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  res.status(410).json({
    code: 'LEGACY_COLLECTION_SLOT_PURCHASE_DISABLED',
    error: 'Collection slots were replaced by merchant credits. Purchase a credit package instead.',
  });
});

app.get('/api/collection-slots/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const reference = String(req.query.reference || '').trim().slice(0, 100);
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  const supabase = paystackSupabase();
  if (!reference || !secret || !supabase) {
    res.status(400).json({ error: 'A valid collection slot payment reference is required.' });
    return;
  }
  const providerResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(15_000),
  });
  const provider = await providerResponse.json() as { status?: boolean; data?: { status?: string; amount?: number; currency?: string } };
  const { data: payment } = await supabase.from('collection_slot_payments').select('*').eq('reference', reference).maybeSingle();
  const providerData = provider.data;
  if (!providerResponse.ok || !provider.status || providerData?.status !== 'success' || !payment || payment.user_id !== req.authUser!.uid || payment.amount !== providerData.amount || providerData.currency !== 'NGN') {
    res.status(400).json({ error: 'This collection slot payment could not be verified.' });
    return;
  }
  await activateCollectionSlot(reference, providerData as Record<string, unknown>);
  const { data: profile } = await supabase.from('profiles').select('collection_slots_purchased').eq('id', req.authUser!.uid).single();
  res.json({ purchasedSlots: Number(profile?.collection_slots_purchased || 0) });
});

app.get('/api/paystack/config-status', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) {
    res.json({ configured: false, keyMode: null, providerReachable: false });
    return;
  }
  let providerReachable = false;
  try {
    const response = await fetch('https://api.paystack.co/bank', {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(10_000),
    });
    providerReachable = response.ok;
  } catch {
    providerReachable = false;
  }
  res.json({
    configured: true,
    keyMode: secret.startsWith('sk_live_') ? 'live' : secret.startsWith('sk_test_') ? 'test' : 'invalid',
    providerReachable,
  });
});

app.get('/api/admin/merchant-credits/config', requireAuth, requireAdmin, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for merchant credit configuration.');
  const [packages, costs, grants] = await Promise.all([
    supabase.from('merchant_credit_packages').select('*').order('sort_order'),
    supabase.from('merchant_credit_action_costs').select('*').order('action'),
    supabase.from('merchant_credit_ledger')
      .select('id,user_id,action,purchased_delta,bonus_delta,audit_data,created_at')
      .eq('action', 'admin_bonus_grant').order('created_at', { ascending: false }).limit(100),
  ]);
  for (const result of [packages, costs, grants]) {
    if (result.error) throw result.error;
  }
  res.json({ packages: packages.data || [], costs: costs.data || [], bonusGrants: grants.data || [] });
});

app.put('/api/admin/merchant-credits/packages', requireAuth, requireAdmin, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const packages = Array.isArray(req.body?.packages) ? req.body.packages.slice(0, 20) : [];
  if (!packages.length) {
    res.status(400).json({ error: 'Provide at least one credit package.' });
    return;
  }
  const rows = packages.map((item: Record<string, unknown>) => {
    const packageKey = String(item.packageKey || item.package_key || '').trim().slice(0, 80);
    const displayName = String(item.displayName || item.display_name || '').trim().slice(0, 80);
    const priceKobo = Number(item.priceKobo ?? item.price_kobo);
    const credits = Number(item.credits);
    if (!packageKey || !displayName || !Number.isInteger(priceKobo) || priceKobo <= 0 || !Number.isInteger(credits) || credits <= 0) {
      throw new Error('Every credit package needs a key, name, positive kobo price and positive credits.');
    }
    return {
      package_key: packageKey,
      display_name: displayName,
      price_kobo: priceKobo,
      credits,
      currency: 'NGN',
      recommended: item.recommended === true,
      best_value: item.bestValue === true || item.best_value === true,
      active: item.active !== false,
      sort_order: Number.isInteger(Number(item.sortOrder ?? item.sort_order)) ? Number(item.sortOrder ?? item.sort_order) : 0,
      updated_at: new Date().toISOString(),
    };
  });
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for merchant credit configuration.');
  const { error } = await supabase.from('merchant_credit_packages').upsert(rows, { onConflict: 'package_key' });
  if (error) throw error;
  res.status(204).send();
});

app.put('/api/admin/merchant-credits/action-costs', requireAuth, requireAdmin, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const costs = Array.isArray(req.body?.costs) ? req.body.costs.slice(0, 20) : [];
  if (!costs.length) {
    res.status(400).json({ error: 'Provide at least one credit action cost.' });
    return;
  }
  const rows = costs.map((item: Record<string, unknown>) => {
    const action = String(item.action || '').trim().slice(0, 80);
    const credits = Number(item.credits);
    if (!action || !Number.isInteger(credits) || credits <= 0) {
      throw new Error('Every credit action needs a name and a positive credit cost.');
    }
    return { action, credits, active: item.active !== false, updated_at: new Date().toISOString() };
  });
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for merchant credit configuration.');
  const { error } = await supabase.from('merchant_credit_action_costs').upsert(rows, { onConflict: 'action' });
  if (error) throw error;
  res.status(204).send();
});

app.post('/api/admin/merchant-credits/bonus-grants', requireAuth, requireAdmin, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const userId = String(req.body?.userId || '').trim();
  const credits = Number(req.body?.credits);
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  const expiresAt = new Date(String(req.body?.expiresAt || ''));
  if (!isUuid(userId) || !Number.isInteger(credits) || credits <= 0 || !reason || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    res.status(400).json({ error: 'Provide a valid merchant, positive credit amount, reason and future expiry.' });
    return;
  }
  const supabase = paystackSupabase();
  if (!supabase) throw new Error('Supabase is required for merchant credit grants.');
  const { data, error } = await supabase.rpc('grant_merchant_bonus_credits', {
    p_user_id: userId,
    p_credits: credits,
    p_expires_at: expiresAt.toISOString(),
    p_reason: reason,
    p_admin_id: req.authUser!.uid,
    p_idempotency_key: getIdempotencyKey(req, 'admin-bonus-grant'),
  });
  if (error) {
    console.error('Super Admin bonus grant failed.', error);
    res.status(merchantCreditErrorStatus(error)).json({ error: 'The bonus credit grant could not be completed.' });
    return;
  }
  res.status(201).json(data);
});

app.put('/api/promo-plans', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const plans = Array.isArray(req.body?.plans) ? req.body.plans.slice(0, 3).map((plan: Record<string, unknown>, index: number) => ({
    id: typeof plan.id === 'string' ? plan.id.slice(0, 80) : `promo-${index + 1}`,
    caption: String(plan.caption || '').trim().slice(0, 120),
    timeRange: String(plan.timeRange || '').trim().slice(0, 80),
    description: String(plan.description || '').trim().slice(0, 600),
    amount: Math.max(0, Number(plan.amount) || 0),
    currency: String(plan.currency || 'USD').slice(0, 8),
    whatsappNumber: String(plan.whatsappNumber || '').slice(0, 40),
    badgeLabel: String(plan.badgeLabel || '').trim().slice(0, 60),
    accentColor: String(plan.accentColor || '#d97706').slice(0, 20),
    isActive: plan.isActive !== false,
  })) : null;
  if (!plans || plans.length !== 3) {
    res.status(400).json({ error: 'Exactly three promotion plans are required.' });
    return;
  }
  if (supabaseDataEnabled) {
    const savedPlans = await savePromoPlans(plans);
    await recordSiteActivity({
      eventType: 'promotion_plans_updated',
      summary: 'Administrator updated the promotion plans offered on the site.',
      actorId: req.authUser!.uid,
      metadata: { planCount: savedPlans.length },
    });
    res.json(savedPlans);
    return;
  }
  await firestore.collection('settings').doc('promoPlans').set({ plans, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.authUser!.uid });
  await recordSiteActivity({
    eventType: 'promotion_plans_updated',
    summary: 'Administrator updated the promotion plans offered on the site.',
    actorId: req.authUser!.uid,
    metadata: { planCount: plans.length },
  });
  res.json(plans);
});

app.put('/api/users/:uid/profile', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const updates = buildProfileUpdate(req.body || {});
  delete updates.isSuperAdmin;
  delete updates.addedByEmail;
  delete updates.followers;
  delete updates.role;
  const uid = req.params.uid;
  const existing = await readProfile(uid);
  if (!existing) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'profile_write', uid)) return;
  const existingRole = existing.role;
  if (existingRole === 'admin' && req.authUser?.email?.trim().toLowerCase() !== 'fountainsdata234@gmail.com') {
    res.status(403).json({ error: 'Only the Super Admin can change administrator access.' });
    return;
  }

  if (typeof req.body?.isBlocked === 'boolean' || typeof req.body?.isWarned === 'boolean' || typeof req.body?.warningNote === 'string') {
    if (existingRole !== 'tailor' && existingRole !== 'fabric_seller') {
      res.status(403).json({ error: 'Customer accounts cannot be blocked or warned.' });
      return;
    }
  }

  if (supabaseDataEnabled) {
    if (typeof req.body?.isPromoted === 'boolean') {
      const promoted = req.body.isPromoted;
      await writeProfile(uid, updates);
      try {
        await updateAuthorPromotion(uid, promoted);
      } catch (error) {
        await writeProfile(uid, { isPromoted: existing.isPromoted === true }).catch(() => undefined);
        throw error;
      }
    } else {
      await writeProfile(uid, updates);
    }
    if (updates.isWarned === true && (existing.isWarned !== true || updates.warningNote !== existing.warningNote)) {
      await createWarningNotification(
        uid,
        String(existing.name || existing.handle || 'seller'),
        String(updates.warningNote || existing.warningNote || 'Please review the platform rules.'),
      );
    }
    invalidatePublicCaches();
    const savedProfile = await readProfile(uid);
    await recordSiteActivity({
      eventType: 'admin_profile_updated',
      summary: 'Administrator updated a member profile or account settings.',
      actorId: req.authUser!.uid,
      targetUserId: uid,
      targetProfile: savedProfile,
      metadata: { changedFields: Object.keys(updates).join(',').slice(0, 200) },
    });
    res.json({ id: uid, ...(savedProfile || {}) });
    return;
  }

  const profileRef = firestore.collection('profiles').doc(uid);
  const existingProfile = await profileRef.get();
  const legacyRole = existingProfile.data()?.role;
  if (legacyRole === 'admin' && req.authUser?.email?.trim().toLowerCase() !== 'fountainsdata234@gmail.com') {
    res.status(403).json({ error: 'Only the Super Admin can change administrator access.' });
    return;
  }

  if (typeof req.body?.isBlocked === 'boolean' || typeof req.body?.isWarned === 'boolean' || typeof req.body?.warningNote === 'string') {
    const targetRole = legacyRole;
    if (targetRole !== 'tailor' && targetRole !== 'fabric_seller') {
      res.status(403).json({ error: 'Customer accounts cannot be blocked or warned.' });
      return;
    }
  }

  await profileRef.set(updates, { merge: true });
  if (updates.isWarned === true && (existing.isWarned !== true || updates.warningNote !== existing.warningNote)) {
    await createWarningNotification(
      uid,
      String(existing.name || existing.handle || 'seller'),
      String(updates.warningNote || existing.warningNote || 'Please review the platform rules.'),
    );
  }

  if (typeof req.body?.isPromoted === 'boolean') {
    const postsSnapshot = await firestore.collection('posts').where('authorId', '==', uid).get();
    await Promise.all(postsSnapshot.docs.map(doc =>
      doc.ref.set({ isPromoted: req.body.isPromoted, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
    ));
  }

  const saved = await profileRef.get();
  await recordSiteActivity({
    eventType: 'admin_profile_updated',
    summary: 'Administrator updated a member profile or account settings.',
    actorId: req.authUser!.uid,
    targetUserId: uid,
    targetProfile: saved.data() as Record<string, unknown>,
    metadata: { changedFields: Object.keys(updates).join(',').slice(0, 200) },
  });
  res.json({ id: uid, ...(saved.data() || {}) });
});

app.post('/api/admin/admins', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'A valid administrator email is required.' });
    return;
  }

  if (supabaseDataEnabled) {
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data: { users }, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw error;
    const target = (users as Array<{ id: string; email?: string; user_metadata: Record<string, unknown>; app_metadata: Record<string, unknown> }>).find(user => user.email?.toLowerCase() === email);
    if (!target) {
      res.status(404).json({ error: 'That email does not belong to a registered Supabase account yet.' });
      return;
    }
    const profile = await readProfile(target.id) || {};
    const { error: authError } = await supabase.auth.admin.updateUserById(target.id, {
      user_metadata: { ...target.user_metadata, role: 'admin' },
      app_metadata: { ...target.app_metadata, role: 'admin', is_admin: true },
    });
    if (authError) throw authError;
    const saved = await upsertProfile(target.id, { ...profile, id: target.id, email, role: 'admin', isSuperAdmin: false, updatedAt: new Date().toISOString() });
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: 'admin_access_granted',
      summary: 'Super Admin granted administrator access to a member.',
      actorId: req.authUser!.uid,
      targetUserId: target.id,
      targetProfile: saved,
    });
    res.status(201).json({ id: target.id, ...snakeToCamel(saved) });
    return;
  }

  try {
    const firebaseUser = await adminAuth.getUserByEmail(email);
    const claims = firebaseUser.customClaims || {};
    await adminAuth.setCustomUserClaims(firebaseUser.uid, { ...claims, admin: true, role: 'admin' });
    const profileRef = firestore.collection('profiles').doc(firebaseUser.uid);
    await profileRef.set({ role: 'admin', isSuperAdmin: false, email, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const saved = await profileRef.get();
    await recordSiteActivity({
      eventType: 'admin_access_granted',
      summary: 'Super Admin granted administrator access to a member.',
      actorId: req.authUser!.uid,
      targetUserId: firebaseUser.uid,
      targetProfile: saved.data() as Record<string, unknown>,
    });
    res.status(201).json({ id: firebaseUser.uid, ...(saved.data() || {}) });
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') {
      res.status(404).json({ error: 'That email does not belong to a registered Firebase account yet.' });
      return;
    }
    throw error;
  }
});

app.delete('/api/admin/admins/:uid', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
  if (req.params.uid === req.authUser!.uid) {
    res.status(400).json({ error: 'The primary administrator cannot remove their own access.' });
    return;
  }
  if (supabaseDataEnabled) {
    const previousProfile = await readProfile(req.params.uid);
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data: { user }, error } = await supabase.auth.admin.getUserById(req.params.uid);
    if (error || !user) {
      res.status(404).json({ error: 'Administrator account not found.' });
      return;
    }
    const { error: authError } = await supabase.auth.admin.updateUserById(user.id, {
      user_metadata: { ...user.user_metadata, role: 'buyer' },
      app_metadata: { ...user.app_metadata, role: 'buyer', is_admin: false },
    });
    if (authError) throw authError;
    await writeProfile(user.id, { role: 'buyer', isSuperAdmin: false, updatedAt: new Date().toISOString() });
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: 'admin_access_removed',
      summary: 'Super Admin removed administrator access from a member.',
      actorId: req.authUser!.uid,
      targetUserId: user.id,
      targetProfile: previousProfile,
    });
    res.status(204).send();
    return;
  }
  const target = await adminAuth.getUser(req.params.uid);
  const previousProfile = await readProfile(req.params.uid);
  const claims = { ...(target.customClaims || {}) };
  delete claims.admin;
  delete claims.role;
  await adminAuth.setCustomUserClaims(req.params.uid, claims);
  await firestore.collection('profiles').doc(req.params.uid).set({ role: 'buyer', isSuperAdmin: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await recordSiteActivity({
    eventType: 'admin_access_removed',
    summary: 'Super Admin removed administrator access from a member.',
    actorId: req.authUser!.uid,
    targetUserId: req.params.uid,
    targetProfile: previousProfile,
  });
  res.status(204).send();
});

app.put('/api/profile', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (!await enforceAbuseLimit(req, res, 'profile_write', req.authUser!.uid)) return;
  const profile = buildProfileUpdate(req.body || {});
  const existingProfile = await readProfile(req.authUser!.uid);
  const isAdminProfile = existingProfile?.role === 'admin' || req.authUser!.admin === true;
  if (!isAdminProfile) {
    const activeAdminIdentities = await refreshActiveAdminIdentityValues();
    const reservedField = ['name', 'handle', 'shopName'].find(field => (
      isReservedPublicIdentity(String(profile[field] || ''), true)
      || matchesReservedPublicIdentity(String(profile[field] || ''), activeAdminIdentities)
    ));
    if (reservedField) {
      res.status(400).json({ error: 'Admin, OBA, owner, boss, site-owner, and the owner’s identity are reserved and cannot be used by another account.' });
      return;
    }
  }
  if (existingProfile) {
    delete profile.role;
    const requestedAddress = req.body?.location && typeof req.body.location.businessAddress === 'string'
      ? req.body.location.businessAddress.trim().slice(0, 300)
      : undefined;
    delete profile.location;
    if (requestedAddress !== undefined) {
      profile.location = {
        ...(existingProfile.location && typeof existingProfile.location === 'object' ? existingProfile.location : {}),
        businessAddress: requestedAddress || undefined,
      };
    }
  }
  delete profile.isPromoted;
  delete profile.isBlocked;
  delete profile.isWarned;
  delete profile.warningNote;
  delete profile.isSuperAdmin;
  delete profile.addedByEmail;
  delete profile.followers;
  const profileValues = { ...profile, id: req.authUser!.uid, email: req.authUser!.email || '' };
  const nameReplacements: Array<{ previousName: string; nextName: string }> = [];
  for (const field of ['name', 'shopName']) {
    const previousName = activityProfileValue(existingProfile, field, field === 'shopName' ? 'shop_name' : field);
    const nextName = activityProfileValue(profile, field);
    if (previousName && nextName && previousName.toLocaleLowerCase() !== nextName.toLocaleLowerCase()) {
      nameReplacements.push({ previousName, nextName });
    }
  }
  let savedProfile: Record<string, unknown>;
  if (supabaseDataEnabled) {
    savedProfile = existingProfile
      ? await updateProfile(req.authUser!.uid, profile)
      : await upsertProfile(req.authUser!.uid, profileValues);
    const welcome = await getMessages(req.authUser!.uid);
    if (!welcome.items.some(message => message.type === 'general' && message.post_title === 'Welcome to Atelier')) {
      const profileName = String(profile.name || req.authUser!.email?.split('@')[0] || 'Atelier Member');
      await createMessage({
        sender_id: req.authUser!.uid,
        sender_name: 'Atelier Team',
        sender_role: 'admin',
        recipient_id: req.authUser!.uid,
        recipient_name: profileName,
        post_id: '',
        post_title: 'Welcome to Atelier',
        content: `Welcome, ${profileName}. Welcome to FABSATTIRE. Explore the marketplace, follow trusted studios, and discover tailored fashion and fabric sellers whenever you are ready.`,
        timestamp: new Date().toISOString(),
        is_read: false,
        type: 'general',
      });
    }
  } else {
    await firestore.collection('profiles').doc(req.authUser!.uid).set(profileValues, { merge: true });
    const welcomeSnapshot = await firestore.collection('messages')
      .where('recipientId', '==', req.authUser!.uid)
      .limit(200)
      .get();
    const hasWelcomeMessage = welcomeSnapshot.docs.some(doc => doc.data().senderId === 'atelier-system');
    if (!hasWelcomeMessage) {
      const profileName = String(profile.name || req.authUser!.email?.split('@')[0] || 'Atelier Member');
      await firestore.collection('messages').add({
        senderId: 'atelier-system', senderName: 'Atelier Team', senderRole: 'admin', recipientId: req.authUser!.uid,
        recipientName: profileName, postId: '', postTitle: 'Welcome to Atelier',
        content: `Welcome, ${profileName}. Welcome to FABSATTIRE. Explore the marketplace, follow trusted studios, and discover tailored fashion and fabric sellers whenever you are ready.`,
        timestamp: new Date().toISOString(), isRead: false, type: 'general',
      });
    }
    const saved = await firestore.collection('profiles').doc(req.authUser!.uid).get();
    savedProfile = saved.data() as Record<string, unknown>;
  }
  if (isAdminProfile) activeAdminIdentityCacheExpiresAt = 0;
  const renamedListings = nameReplacements.length
    ? supabaseDataEnabled
      ? await renameSellerListingTitles(req.authUser!.uid, nameReplacements)
      : await renameFirestoreListingTitles(req.authUser!.uid, nameReplacements)
    : [];
  const changedFields = Object.keys(profile).filter(field =>
    JSON.stringify(existingProfile?.[field] ?? null) !== JSON.stringify(profile[field] ?? null));
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: existingProfile ? 'profile_updated' : 'account_created',
    summary: existingProfile ? 'Account profile updated.' : 'Account profile created.',
    actorId: req.authUser!.uid,
    actorProfile: savedProfile,
    metadata: {
      changedFields: changedFields.join(',').slice(0, 200),
      renamedListingCount: renamedListings.length,
    },
  });
  await Promise.all(renamedListings.map(listing => recordSiteActivity({
    eventType: 'listing_title_renamed',
    summary: `Listing title updated to reflect the merchant's current name.`,
    actorId: req.authUser!.uid,
    actorProfile: savedProfile,
    listingId: listing.id,
    listingTitle: listing.title,
    listingHandle: activityProfileValue(savedProfile, 'handle'),
    metadata: { previousTitle: listing.previousTitle.slice(0, 240) },
  })));
  res.json(savedProfile);
});

app.post('/api/profile/warning/acknowledge', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const profile = await readProfile(uid);
  if (!profile || !['tailor', 'fabric_seller'].includes(String(profile.role))) {
    res.status(403).json({ error: 'Only a merchant can acknowledge a merchant warning.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'profile_write', uid)) return;
  await writeProfile(uid, { isWarned: false, updatedAt: new Date().toISOString() });
  res.status(204).send();
});

app.delete('/api/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const profile = await readProfile(uid);
  if (supabaseDataEnabled) {
    await deleteSupabaseAccount(uid);
    await recordSiteActivity({
      eventType: 'account_deleted',
      summary: 'Member permanently deleted their account and site data.',
      actorId: req.authUser!.uid,
      targetUserId: uid,
      actorProfile: profile,
      targetProfile: profile,
    });
    res.status(204).send();
    return;
  }
  await deleteCloudinaryUserMedia(uid);
  const postsSnapshot = await firestore.collection('posts').where('authorId', '==', uid).get();
  const messages = await Promise.all([
    firestore.collection('messages').where('senderId', '==', uid).get(),
    firestore.collection('messages').where('recipientId', '==', uid).get(),
  ]);
  const discoveryEvents = await firestore.collection('discoveryEvents').where('userId', '==', uid).get();
  const pushTokens = await firestore.collection('pushTokens').where('uid', '==', uid).get();
  const fabricRequests = await Promise.all([
    firestore.collection('fabricRequests').where('buyerId', '==', uid).get(),
    firestore.collection('fabricRequests').where('sellerId', '==', uid).get(),
  ]);
  const removableDocs = [
    ...messages.flatMap(snapshot => snapshot.docs),
    ...discoveryEvents.docs,
    ...pushTokens.docs,
    ...fabricRequests.flatMap(snapshot => snapshot.docs),
  ];
  await Promise.all(pushTokens.docs.map(async doc => {
    const token = doc.data().token;
    if (typeof token !== 'string') return;
    await Promise.all([
      getMessaging().unsubscribeFromTopic(token, `user_${uid}`).catch(() => undefined),
      getMessaging().unsubscribeFromTopic(token, 'marketplace_updates').catch(() => undefined),
    ]);
  }));
  for (let index = 0; index < removableDocs.length; index += 400) {
    const batch = firestore.batch();
    removableDocs.slice(index, index + 400).forEach(doc => batch.delete(doc.ref));
    await batch.commit();
  }
  await Promise.all(postsSnapshot.docs.map(post => firestore.recursiveDelete(post.ref)));
  await firestore.recursiveDelete(firestore.collection('profiles').doc(uid));
  try {
    await adminAuth.deleteUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
  }
  await recordSiteActivity({
    eventType: 'account_deleted',
    summary: 'Member permanently deleted their account and site data.',
    actorId: uid,
    actorProfile: profile,
    targetUserId: uid,
    targetProfile: profile,
  });
  res.status(204).send();
});

async function loadPublicSitemapEntries() {
  await refreshActiveAdminIdentityValues();
  const { profiles, posts } = await getSeoIndexRecords();
  return buildPublicSitemapEntries(profiles, posts, isPublicProfileVisible);
}

async function sendSitemap(res: Response, part?: number) {
  try {
    const sitemap = renderSitemap(await loadPublicSitemapEntries(), part);
    if (!sitemap) {
      res.status(404).type('text/plain').send('Sitemap part not found.');
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=900, stale-while-revalidate=3600');
    res.type('application/xml').send(sitemap);
  } catch (error) {
    console.error('Unable to generate the public sitemap.', error);
    res.status(503).type('text/plain').send('The public sitemap is temporarily unavailable.');
  }
}

app.get('/sitemap.xml', async (_req: Request, res: Response) => {
  await sendSitemap(res);
});

app.get('/sitemap-part/:part', async (req: Request, res: Response) => {
  const part = Number(req.params.part);
  if (!Number.isSafeInteger(part) || part < 1) {
    res.status(404).type('text/plain').send('Sitemap part not found.');
    return;
  }
  await sendSitemap(res, part);
});

app.get('/api/public/share/style-references/:referenceId', async (req, res) => {
  if (!isUuid(req.params.referenceId)) {
    res.status(400).json({ error: 'Choose a valid inspiration post.', code: 'INVALID_STYLE_REFERENCE' });
    return;
  }

  try {
    const reference = await getMarketplaceStyleReference(req.params.referenceId);
    if (!reference) {
      res.status(404).json({ error: 'This inspiration post is no longer available.', code: 'STYLE_REFERENCE_NOT_FOUND' });
      return;
    }

    let imageUrl: URL;
    try {
      imageUrl = new URL(String(reference.image_url || ''));
    } catch {
      res.status(404).json({ error: 'This inspiration image is unavailable.', code: 'IMAGE_NOT_FOUND' });
      return;
    }
    if (imageUrl.protocol !== 'https:') {
      res.status(404).json({ error: 'This inspiration image is unavailable.', code: 'IMAGE_NOT_FOUND' });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    const previewImage = getSocialPreviewImage(imageUrl.href);
    res.json({
      title: 'Style inspiration | Fabsattire',
      description: 'Explore this style inspiration on Fabsattire.',
      ...previewImage,
      imageAlt: 'Fashion style and fabric inspiration from Fabsattire',
    });
  } catch (error) {
    console.error('Unable to load public style-reference share metadata.', error);
    res.status(503).json({ error: 'Inspiration details are temporarily unavailable.', code: 'SHARE_METADATA_UNAVAILABLE' });
  }
});

app.get('/api/public/share/collections/:handle/:collectionId', async (req, res) => {
  const requestedHandle = String(req.params.handle || '').trim();
  const collectionId = String(req.params.collectionId || '').trim();
  if (!/^[a-z0-9._-]+$/i.test(requestedHandle) || !collectionId || collectionId.length > 128) {
    res.status(400).json({ error: 'Choose a valid merchant collection.', code: 'INVALID_COLLECTION' });
    return;
  }

  try {
    const result = await findPublicSellerCollection(requestedHandle, collectionId);
    if (!result) {
      res.status(404).json({ error: 'This merchant collection is no longer available.', code: 'COLLECTION_NOT_FOUND' });
      return;
    }

    const { collection, seller } = result;
    const sellerHandle = getHandleSlug(String(seller.handle || ''));
    const sellerName = listingText(seller.shop_name || seller.shopName || seller.name, 120) || 'Independent merchant';
    const title = listingText(collection.title, 120);
    const description = listingText(collection.description, 1000);
    const imageUrls = getPublicCollectionImageUrls(getCollectionImageUrls(collection));
    if (!title || imageUrls.length === 0) {
      res.status(404).json({ error: 'This merchant collection is no longer available.', code: 'COLLECTION_NOT_FOUND' });
      return;
    }

    const readiness = getCollectionIndexingReadiness({ title, description, imageUrls }, true);
    const canonicalUrl = `https://www.fabsattire.com/@${sellerHandle}/collection/${encodeURIComponent(String(collection.id || collectionId))}`;
    const sellerUrl = `https://www.fabsattire.com/@${sellerHandle}`;
    const pageDescription = description || `Explore ${title}, a collection from ${sellerName} on Fabsattire.`;
    const previewImage = getSocialPreviewImage(imageUrls[0]);
    const structuredData = readiness.isIndexable
      ? {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: title,
        description: pageDescription,
        url: canonicalUrl,
        image: imageUrls,
        about: { '@type': 'Organization', name: sellerName, url: sellerUrl },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: imageUrls.length,
          itemListElement: imageUrls.map((imageUrl, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            item: {
              '@type': 'ImageObject',
              name: `${title} - Look ${index + 1}`,
              contentUrl: imageUrl,
            },
          })),
        },
      }
      : undefined;
    const createdAtValue = collection.createdAt || collection.created_at;
    const createdAt = typeof createdAtValue === 'string'
      ? createdAtValue
      : createdAtValue && typeof createdAtValue === 'object'
        && 'toDate' in createdAtValue
        && typeof (createdAtValue as { toDate?: unknown }).toDate === 'function'
        ? (createdAtValue as { toDate: () => Date }).toDate().toISOString()
        : '';

    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      collection: {
        id: String(collection.id || collectionId),
        sellerId: String(collection.sellerId || collection.seller_id || seller.id || ''),
        title,
        description,
        imageUrls,
        createdAt,
      },
      canonicalUrl,
      indexable: readiness.isIndexable,
      readiness,
      seller: {
        handle: sellerHandle,
        name: sellerName,
        ...(typeof (seller.avatar_url || seller.avatarUrl) === 'string'
          ? { avatarUrl: String(seller.avatar_url || seller.avatarUrl) }
          : {}),
      },
      title: `${title} by ${sellerName} | Fabsattire`,
      description: pageDescription,
      ...previewImage,
      imageAlt: `${title} collection by ${sellerName}`,
      structuredData,
    });
  } catch (error) {
    console.error('Unable to load public merchant collection metadata.', error);
    res.status(503).json({ error: 'Merchant collection details are temporarily unavailable.', code: 'SHARE_METADATA_UNAVAILABLE' });
  }
});

app.get('/api/public/share/profiles/:handle', async (req, res) => {
  const requestedHandle = String(req.params.handle || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(requestedHandle)) {
    res.status(400).json({ error: 'Choose a valid merchant profile.', code: 'INVALID_PROFILE' });
    return;
  }

  try {
    await refreshActiveAdminIdentityValues();
    const profiles = supabaseDataEnabled
      ? await getUsers()
      : (await firestore.collection('profiles').get()).docs.map(doc => doc.data() as Record<string, unknown>);
    const profile = profiles.find(candidate => {
      const handle = String(candidate.handle || '').replace(/^@/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '-');
      return handle === requestedHandle
        && (candidate.role === 'tailor' || candidate.role === 'fabric_seller')
        && isPublicProfileVisible(candidate);
    });

    if (!profile) {
      res.status(404).json({ error: 'This merchant profile is no longer available.', code: 'PROFILE_NOT_FOUND' });
      return;
    }

    let imageUrl: URL | null = null;
    try {
      const candidate = new URL(String(profile.avatar_url || profile.avatarUrl || ''));
      if (candidate.protocol === 'https:') imageUrl = candidate;
    } catch {
      imageUrl = null;
    }

    const name = listingText(profile.shop_name || profile.shopName || profile.name, 120) || 'Independent merchant';
    const description = listingText(profile.bio, 300) || `Meet ${name} on Fabsattire.`;
    const previewImage = imageUrl
      ? getSocialPreviewImage(imageUrl.href, 'face')
      : getSocialPreviewImage('', 'face');
    const profileUrl = `https://www.fabsattire.com/@${encodeURIComponent(requestedHandle)}`;
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      title: `${name} | Fabsattire`,
      description,
      ...previewImage,
      imageAlt: `${name} profile picture`,
      structuredData: buildProfilePageStructuredData(profile, profileUrl, name, description, imageUrl?.href || ''),
    });
  } catch (error) {
    console.error('Unable to load public merchant profile share metadata.', error);
    res.status(503).json({ error: 'Merchant profile share details are temporarily unavailable.', code: 'SHARE_METADATA_UNAVAILABLE' });
  }
});

app.get('/api/public/share/posts/:postId', async (req, res) => {
  if (!isUuid(req.params.postId)) {
    res.status(400).json({ error: 'Choose a valid post.', code: 'INVALID_POST' });
    return;
  }

  try {
    const post = await getPost(req.params.postId);
    const author = post?.author as Record<string, unknown> | undefined;
    const isPublicPost = Boolean(post
      && post.status === 'published'
      && post.moderation_status === 'approved'
      && post.published_at
      && !post.deleted_at
      && post.is_blocked === false
      && post.availability !== 'unavailable'
      && post.availability !== 'sold_out'
      && author?.is_blocked === false);

    if (!post || !isPublicPost) {
      res.status(404).json({ error: 'This post is no longer available.', code: 'POST_NOT_FOUND' });
      return;
    }

    const imageAssets = Array.isArray(post.image_assets) ? post.image_assets : [];
    const primaryAsset = imageAssets.find(asset => asset && typeof asset === 'object'
      && typeof (asset as Record<string, unknown>).url === 'string'
      && (asset as Record<string, unknown>).url);
    const primaryAssetRecord = primaryAsset as Record<string, unknown> | undefined;
    const imageCandidate = primaryAssetRecord?.url || post.image_url;
    let imageUrl: URL;
    try {
      imageUrl = new URL(String(imageCandidate || ''));
    } catch {
      res.status(404).json({ error: 'This post image is unavailable.', code: 'IMAGE_NOT_FOUND' });
      return;
    }
    if (imageUrl.protocol !== 'https:') {
      res.status(404).json({ error: 'This post image is unavailable.', code: 'IMAGE_NOT_FOUND' });
      return;
    }

    const title = listingText(post.title, 120);
    const sellerName = listingText(author?.shop_name || author?.name, 100);
    const description = listingText(post.description, 300) || `View ${title} on Fabsattire.`;
    const imageAlt = listingText(post.image_alt, 180) || title;
    const imageType = typeof primaryAssetRecord?.mime_type === 'string'
      ? primaryAssetRecord.mime_type
      : typeof primaryAssetRecord?.mimeType === 'string'
        ? primaryAssetRecord.mimeType
        : undefined;
    const imageWidth = Number(primaryAssetRecord?.width);
    const imageHeight = Number(primaryAssetRecord?.height);
    const previewImage = getSocialPreviewImage(imageUrl.href);
    const previewWidth = previewImage.imageWidth
      || (Number.isSafeInteger(imageWidth) && imageWidth > 0 ? imageWidth : undefined);
    const previewHeight = previewImage.imageHeight
      || (Number.isSafeInteger(imageHeight) && imageHeight > 0 ? imageHeight : undefined);
    const authorHandle = String(author?.handle || '').trim().replace(/^@/, '').toLowerCase();
    const postUrl = authorHandle
      ? `https://www.fabsattire.com/@${encodeURIComponent(authorHandle)}/post/${encodeURIComponent(req.params.postId)}`
      : `https://www.fabsattire.com/marketplace?post=${encodeURIComponent(req.params.postId)}`;
    const structuredData = buildProductStructuredData(post, sellerName, postUrl, imageUrl.href);

    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({
      title: `${title}${sellerName ? ` by ${sellerName}` : ''} | Fabsattire`,
      description,
      ...previewImage,
      imageAlt,
      ...(!previewImage.imageType && imageType ? { imageType } : {}),
      ...(previewWidth ? { imageWidth: previewWidth } : {}),
      ...(previewHeight ? { imageHeight: previewHeight } : {}),
      ...(structuredData ? { structuredData } : {}),
    });
  } catch (error) {
    console.error('Unable to load public post share metadata.', error);
    res.status(503).json({ error: 'Post share details are temporarily unavailable.', code: 'SHARE_METADATA_UNAVAILABLE' });
  }
});

app.get('/api/posts', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const search = typeof req.query.q === 'string' ? listingText(req.query.q, 80) : '';
  try {
    await refreshActiveAdminIdentityValues();
    if (!search && postsCache && postsCache.expiresAt > Date.now()) {
      setMarketplaceResponseCacheHeaders(req, res);
      res.json(postsCache.value);
      return;
    }

    let posts: Array<Record<string, unknown> & { id: string; isBlocked?: boolean }>;
    if (supabaseDataEnabled) {
      const rows = await getPosts(16, search || undefined);
      posts = rows.map(row => {
        const author = row.author as Record<string, unknown> || {};
        const normalized = snakeToCamel({ ...row, author }) as Record<string, unknown>;
        return {
          ...normalized,
          id: String(normalized.id),
          authorName: getPublicAuthorName(author),
          authorRole: author.role || 'tailor',
          authorHandle: author.handle || '@atelier_member',
          authorAvatar: author.avatar_url || author.avatarUrl || '',
          authorLocation: author.location || { country: '', state: '', city: '' },
          authorIsBlocked: author.is_blocked === true || author.isBlocked === true,
          authorWhatsapp: author.whatsapp_number || author.whatsappNumber || '',
          isBlocked: normalized.isBlocked === true,
          likes: [],
          saves: [],
          likeCount: Number(normalized.likeCount) || 0,
          saveCount: Number(normalized.saveCount) || 0,
          rating: Number(normalized.ratingAverage) || 0,
          ratingCount: Number(normalized.ratingCount) || 0,
          imageAlt: typeof normalized.imageAlt === 'string' ? normalized.imageAlt.trim() : undefined,
        };
      }).filter(post => post.isBlocked !== true && post.authorIsBlocked !== true);
    } else {
      const snapshot = await firestore.collection('posts').orderBy('createdAt', 'desc').limit(16).get();
      const authorIds = [...new Set(snapshot.docs.map(doc => String(doc.data().authorId || '')).filter(Boolean))];
      const authorRefs = authorIds.map(uid => firestore.collection('profiles').doc(uid));
      const authorSnapshots = authorRefs.length > 0 ? await firestore.getAll(...authorRefs) : [];
      const profiles = new Map(authorSnapshots.map(doc => [doc.id, doc.data()]));
      posts = (await Promise.all(snapshot.docs.map(async doc => {
        const data = doc.data() as Record<string, unknown>;
        const author = profiles.get(String(data.authorId)) || {};
        const [likesSnapshot, savesSnapshot, ratingsSnapshot] = await Promise.all([
          doc.ref.collection('likes').get(), doc.ref.collection('saves').get(), doc.ref.collection('ratings').get(),
        ]);
        const validRatings = ratingsSnapshot.docs.map(item => ({ userId: item.id, rating: Number(item.data().rating) })).filter(item => item.rating >= 1 && item.rating <= 5);
        return {
          id: doc.id, ...data,
          authorName: getPublicAuthorName(author), authorRole: author.role || 'tailor',
          authorHandle: author.handle || '@atelier_member', authorAvatar: author.avatarUrl || '', authorLocation: author.location || { country: '', state: '', city: '' },
          authorIsBlocked: author.isBlocked === true, authorWhatsapp: author.whatsappNumber || '', isBlocked: data.isBlocked === true,
          likes: likesSnapshot.docs.map(item => item.id), saves: savesSnapshot.docs.map(item => item.id),
          rating: validRatings.length ? validRatings.reduce((sum, item) => sum + item.rating, 0) / validRatings.length : 0,
          ratingCount: validRatings.length,
          imageAlt: typeof data.imageAlt === 'string' ? data.imageAlt.trim() : undefined,
        };
      }))).filter(post => post.isBlocked !== true && post.authorIsBlocked !== true);
    }
    if (!search) {
      const expiresAt = Date.now() + PUBLIC_CACHE_TTL_MS;
      postsCache = { expiresAt, staleUntil: expiresAt + PUBLIC_CACHE_STALE_MS, value: posts };
    }
    if (!search) setMarketplaceResponseCacheHeaders(req, res);
    res.json(posts);
  } catch (error) {
    console.error('Unable to load marketplace posts', error);
    if (!search && !req.headers.authorization && postsCache && postsCache.staleUntil > Date.now()) {
      console.warn('Marketplace posts are temporarily unavailable; returning the last successful listings.');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Warning', '110 - "Response is stale"');
      res.json(postsCache.value);
      return;
    }
    res.status(503).json({ error: 'Marketplace data is temporarily unavailable. Please try again shortly.' });
  }
});

const MARKETPLACE_VIEWS = new Set(['all', 'clothing', 'fabrics', 'tailors', 'for-you', 'newest']);
const MARKETPLACE_SORTS = new Set(['relevance', 'newest', 'price_asc', 'price_desc', 'rating', 'popularity']);
const MARKETPLACE_CURSOR_FIELDS: Record<string, string[]> = {
  relevance: ['popularity_score', 'published_at', 'id'],
  newest: ['published_at', 'id'],
  price_asc: ['price_min', 'published_at', 'id'],
  price_desc: ['price_min', 'published_at', 'id'],
  rating: ['rating_average', 'published_at', 'id'],
  popularity: ['popularity_score', 'published_at', 'id'],
};

function decodeMarketplaceCursor(encoded: unknown, sort: string, rankedSearch = false): MarketplaceCursor | undefined {
  if (encoded === undefined) return undefined;
  if (typeof encoded !== 'string' || encoded.length > 2048) throw new Error('Invalid marketplace pagination cursor.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid marketplace pagination cursor.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid marketplace pagination cursor.');
  const cursor = parsed as Partial<MarketplaceCursor>;
  const fields = rankedSearch && sort === 'relevance' ? ['search_score', 'id'] : MARKETPLACE_CURSOR_FIELDS[sort];
  if (cursor.sort !== sort || !Array.isArray(cursor.values) || cursor.values.length !== fields.length) {
    throw new Error('Invalid marketplace pagination cursor.');
  }

  const values = cursor.values;
  const valid = values.every((value, index) => {
    const field = fields[index];
    if (field === 'id') return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    if (field === 'published_at') return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
    if (field === 'is_promoted') return typeof value === 'boolean';
    if (field === 'search_score') return typeof value === 'number' && Number.isFinite(value);
    if (field === 'price_min') return value === null || (typeof value === 'number' && Number.isFinite(value));
    return typeof value === 'number' && Number.isFinite(value);
  });
  if (!valid) throw new Error('Invalid marketplace pagination cursor.');
  return cursor as MarketplaceCursor;
}

app.get('/api/marketplace/feed', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const view = typeof req.query.view === 'string' ? req.query.view : 'for-you';
  const requestedSort = typeof req.query.sort === 'string' ? req.query.sort : (view === 'for-you' ? 'relevance' : 'newest');
  if (!MARKETPLACE_VIEWS.has(view) || !MARKETPLACE_SORTS.has(requestedSort)) {
    res.status(400).json({ error: 'Choose a valid marketplace view and sort order.' });
    return;
  }
  const sort = view === 'newest' ? 'newest' : view === 'for-you' ? 'relevance' : requestedSort;

  const limitValue = typeof req.query.limit === 'string' ? Number(req.query.limit) : 24;
  if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 48) {
    res.status(400).json({ error: 'Marketplace page size must be between 1 and 48.' });
    return;
  }

  const search = typeof req.query.search === 'string' ? listingText(req.query.search, 80) : '';
  if (parseMarketplaceSearch(search).termGroups.length > 20) {
    res.status(400).json({ error: 'Shorten the search query to 20 searchable terms or fewer.' });
    return;
  }
  const rankedSearch = Boolean(search && sort === 'relevance');
  let cursor: MarketplaceCursor | undefined;
  try {
    cursor = decodeMarketplaceCursor(req.query.cursor, sort, rankedSearch);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid marketplace pagination cursor.' });
    return;
  }

  const categoryId = typeof req.query.categoryId === 'string' ? listingText(req.query.categoryId, 80) : '';
  const tag = typeof req.query.tag === 'string' ? listingText(req.query.tag, 48) : '';
  const country = typeof req.query.country === 'string' ? listingText(req.query.country, 80) : '';
  const state = typeof req.query.state === 'string' ? listingText(req.query.state, 80) : '';
  const city = typeof req.query.city === 'string' ? listingText(req.query.city, 80) : '';
  const minimumPrice = req.query.minimumPrice === undefined ? undefined : Number(req.query.minimumPrice);
  const maximumPrice = req.query.maximumPrice === undefined ? undefined : Number(req.query.maximumPrice);
  if ((minimumPrice !== undefined && (!Number.isFinite(minimumPrice) || minimumPrice < 0))
    || (maximumPrice !== undefined && (!Number.isFinite(maximumPrice) || maximumPrice < 0))
    || (minimumPrice !== undefined && maximumPrice !== undefined && minimumPrice > maximumPrice)) {
    res.status(400).json({ error: 'Enter a valid marketplace price range.' });
    return;
  }
  const currency = listingText(req.query.currency, 8).toUpperCase();
  if ((minimumPrice !== undefined || maximumPrice !== undefined) && !/^[A-Z]{3,8}$/.test(currency)) {
    res.status(400).json({ error: 'Choose a currency when filtering by price.' });
    return;
  }
  const material = listingText(req.query.material, 80);
  const colour = listingText(req.query.colour, 80);
  const size = listingText(req.query.size, 24);
  const fulfilment = typeof req.query.fulfilment === 'string' && ['ready_made', 'made_to_order'].includes(req.query.fulfilment) ? req.query.fulfilment : '';
  const availability = typeof req.query.availability === 'string' && ['available', 'made_to_order', 'limited'].includes(req.query.availability) ? req.query.availability : '';
  if ((req.query.fulfilment !== undefined && !fulfilment) || (req.query.availability !== undefined && !availability)) {
    res.status(400).json({ error: 'Choose a valid availability or fulfilment filter.' });
    return;
  }
  const locationHint = parseMarketplaceSearch(search).locationHint;
  const cacheKey = JSON.stringify({ view, sort, search, categoryId, tag, country, state, city, minimumPrice, maximumPrice, currency, material, colour, size, fulfilment, availability, cursor, limitValue });
  try {
    await refreshActiveAdminIdentityValues();
  } catch (error) {
    console.error('Administrator identities could not be refreshed for the marketplace feed.', error);
    res.status(503).json({ error: 'Marketplace listings could not be loaded right now. Please retry.' });
    return;
  }
  const cached = req.authUser || req.headers.authorization ? undefined : marketplaceFeedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    setMarketplaceResponseCacheHeaders(req, res);
    res.json(cached.value);
    return;
  }

  try {
    const { rows, hasMore, nextSearchCursor } = await getMarketplacePostsPage({
      view,
      sort,
      search: search || undefined,
      locationHint: locationHint || undefined,
      categoryId: categoryId || undefined,
      tag: tag || undefined,
      country: country || undefined,
      state: state || undefined,
      city: city || undefined,
      minimumPrice,
      maximumPrice,
      currency: currency || undefined,
      material: material || undefined,
      colour: colour || undefined,
      size: size || undefined,
      fulfilment: fulfilment || undefined,
      availability: availability || undefined,
      viewerId: req.authUser?.uid,
      cursor,
      limit: limitValue,
    });
    const postIds = rows.map(row => String(row.id));
    const sellerIds = rows.map(row => String(row.author_id || '')).filter(Boolean);
    const [interactionResult, listingReviewResult, sellerReviewResult] = await Promise.allSettled([
      getMarketplaceViewerInteractions(postIds, req.authUser?.uid),
      getMarketplaceReviewSummaries('listing', postIds),
      getMarketplaceReviewSummaries('seller', sellerIds),
    ]);
    const interactions = interactionResult.status === 'fulfilled'
      ? interactionResult.value
      : { likes: new Set<string>(), saves: new Set<string>() };
    const listingReviews = listingReviewResult.status === 'fulfilled' ? listingReviewResult.value : new Map<string, ProfileRecord>();
    const sellerReviews = sellerReviewResult.status === 'fulfilled' ? sellerReviewResult.value : new Map<string, ProfileRecord>();
    if (interactionResult.status === 'rejected'
      || listingReviewResult.status === 'rejected'
      || sellerReviewResult.status === 'rejected') {
      console.warn('Marketplace feed enrichment is temporarily unavailable; returning listings without some account or review details.', {
        interactions: interactionResult.status === 'rejected' ? interactionResult.reason : undefined,
        listingReviews: listingReviewResult.status === 'rejected' ? listingReviewResult.reason : undefined,
        sellerReviews: sellerReviewResult.status === 'rejected' ? sellerReviewResult.reason : undefined,
      });
    }
    const items = rows.map(row => {
      const author = row.author as Record<string, unknown> || {};
      const post = snakeToCamel(row) as Record<string, unknown>;
      const id = String(post.id);
      const listingReview = listingReviews.get(id);
      const sellerReview = sellerReviews.get(String(post.authorId || ''));
      return {
        ...post,
        id,
        title: String(post.title || 'Untitled atelier listing'),
        authorId: String(post.authorId || ''),
        authorName: getPublicAuthorName(author),
        authorRole: author.role === 'fabric_seller' ? 'fabric_seller' : 'tailor',
        authorHandle: String(author.handle || '@atelier_member'),
        authorAvatar: String(author.avatar_url || ''),
        authorLocation: author.location || {},
        authorWhatsapp: String(author.whatsapp_number || ''),
        isPromoted: post.isPromoted === true || author.is_promoted === true,
        likes: interactions.likes.has(id) && req.authUser ? [req.authUser.uid] : [],
        saves: interactions.saves.has(id) && req.authUser ? [req.authUser.uid] : [],
        likeCount: Number(post.likeCount) || 0,
        saveCount: Number(post.saveCount) || 0,
        rating: Number(listingReview?.average) || 0,
        ratingCount: Number(listingReview?.count) || 0,
        confidenceAdjustedRating: listingReview?.confidenceAdjustedRating ?? null,
        sellerRating: Number(sellerReview?.average) || 0,
        sellerReviewCount: Number(sellerReview?.count) || 0,
        sellerConfidenceAdjustedRating: sellerReview?.confidenceAdjustedRating ?? null,
        trendScore: Number(post.trendScore) || 0,
        trendConfidence: Number(post.trendConfidence) || 0,
        searchLocationMatch: post.searchLocationMatch === true,
        searchLocationHint: rankedSearch ? locationHint || undefined : undefined,
        imageAlt: typeof post.imageAlt === 'string' ? post.imageAlt.trim() : '',
      };
    });
    const lastRow = rows[rows.length - 1];
    const nextCursor = rankedSearch && nextSearchCursor
      ? Buffer.from(JSON.stringify(nextSearchCursor)).toString('base64url')
      : hasMore && lastRow
      ? Buffer.from(JSON.stringify({
          sort,
          values: MARKETPLACE_CURSOR_FIELDS[sort].map(field => {
            const value = lastRow[field];
            return value === undefined ? null : value;
          }),
        })).toString('base64url')
      : null;
    const result = { items, nextCursor, hasMore };
    if (!req.authUser) {
      if (marketplaceFeedCache.size >= 100) {
        const oldestKey = marketplaceFeedCache.keys().next().value;
        if (oldestKey) marketplaceFeedCache.delete(oldestKey);
      }
      const expiresAt = Date.now() + 30_000;
      marketplaceFeedCache.set(cacheKey, { expiresAt, staleUntil: expiresAt + PUBLIC_CACHE_STALE_MS, value: result });
    }
    setMarketplaceResponseCacheHeaders(req, res);
    res.json(result);
  } catch (error) {
    console.error('Unable to load paginated marketplace feed.', error);
    if (cached && cached.staleUntil > Date.now()) {
      console.warn('Marketplace feed is temporarily unavailable; returning the last successful page.');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Warning', '110 - "Response is stale"');
      res.json(cached.value);
      return;
    }
    if (!req.headers.authorization
      && ['all', 'for-you'].includes(view)
      && ['newest', 'relevance'].includes(sort)
      && !search && !categoryId && !tag && !country && !state && !city
      && minimumPrice === undefined && maximumPrice === undefined
      && !material && !colour && !size && !fulfilment && !availability
      && postsCache && postsCache.staleUntil > Date.now()
      && Array.isArray(postsCache.value)) {
      console.warn('Marketplace feed query failed; using the last successful public listings.');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Warning', '110 - "Response is stale"');
      res.json({ items: postsCache.value.slice(0, limitValue), nextCursor: null, hasMore: false });
      return;
    }
    res.status(503).json({ error: 'Marketplace listings could not be loaded right now. Please retry.' });
  }
});

const MARKETPLACE_TREND_CATEGORIES = new Set<MarketplaceTrendCategory>([
  'TRENDING_NOW', 'RISING', 'POPULAR', 'NEW_NOTICED', 'HIGHLY_RATED', 'MOST_VIEWED',
]);
const MARKETPLACE_TREND_SCOPES = new Set(['global', 'region', 'category', 'style']);
const SERVER_RECORDED_ENGAGEMENT_TYPES = new Set<MarketplaceEngagementEventType>([
  'IMPRESSION', 'VIEW', 'SHARE', 'ENQUIRY', 'HIDE',
]);

app.get('/api/marketplace/listings/:listingId/image-download', optionalAuth, async (req: AuthenticatedRequest, res) => {
  if (!isUuid(req.params.listingId)) {
    res.status(400).json({ error: 'Choose a valid listing.', code: 'INVALID_LISTING' });
    return;
  }

  try {
    const listing = await getPost(req.params.listingId);
    const author = listing?.author as Record<string, unknown> | undefined;
    if (!listing || !['CLOTHING', 'FABRIC'].includes(String(listing.listing_type))
      || listing.status !== 'published'
      || listing.moderation_status !== 'approved'
      || listing.deleted_at
      || listing.is_blocked
      || listing.availability === 'unavailable'
      || listing.availability === 'sold_out'
      || author?.is_blocked) {
      res.status(404).json({ error: 'This listing is no longer available.', code: 'LISTING_NOT_FOUND' });
      return;
    }

    const imageUrl = typeof listing.image_url === 'string' ? listing.image_url : '';
    let source: URL;
    try {
      source = new URL(imageUrl);
    } catch {
      res.status(404).json({ error: 'This image is no longer available.', code: 'IMAGE_NOT_FOUND' });
      return;
    }
    const supabaseHost = new URL(process.env.SUPABASE_URL!).hostname;
    const trustedStorageUrl = source.protocol === 'https:'
      && source.hostname === supabaseHost
      && source.pathname.startsWith('/storage/v1/object/public/uploads/');
    const trustedCloudinaryUrl = source.protocol === 'https:'
      && source.hostname === 'res.cloudinary.com'
      && /^\/[a-z0-9_-]+\/image\/upload\//i.test(source.pathname);
    if ((!trustedStorageUrl && !trustedCloudinaryUrl) || source.username || source.password || source.port) {
      res.status(404).json({ error: 'This image is no longer available.', code: 'IMAGE_NOT_FOUND' });
      return;
    }

    const upstream = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 503).json({
        error: upstream.status === 404 ? 'This image is no longer available.' : "We couldn't download this image. Please try again.",
        code: upstream.status === 404 ? 'IMAGE_NOT_FOUND' : 'IMAGE_DOWNLOAD_UNAVAILABLE',
      });
      return;
    }
    const contentType = upstream.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() || '';
    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (!/^image\/(?:jpeg|png|webp|avif|gif)$/.test(contentType)
      || (contentLength > 20 * 1024 * 1024)) {
      res.status(415).json({ error: 'This image cannot be downloaded. Please try another listing.', code: 'IMAGE_FORMAT_UNAVAILABLE' });
      return;
    }
    const reader = upstream.body?.getReader();
    if (!reader) {
      res.status(503).json({ error: "We couldn't download this image. Please try again.", code: 'IMAGE_DOWNLOAD_UNAVAILABLE' });
      return;
    }
    const imageChunks: Buffer[] = [];
    let imageLength = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      imageLength += value.byteLength;
      if (imageLength > 20 * 1024 * 1024) {
        await reader.cancel();
        res.status(413).json({ error: 'This image is too large to download.', code: 'IMAGE_TOO_LARGE' });
        return;
      }
      imageChunks.push(Buffer.from(value));
    }
    const image = Buffer.concat(imageChunks, imageLength);
    if (!image.length) {
      res.status(413).json({ error: 'This image is too large to download.', code: 'IMAGE_TOO_LARGE' });
      return;
    }

    const title = String(listing.title || 'atelier_piece')
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'atelier_piece';
    const extension = contentType === 'image/png' ? 'png'
      : contentType === 'image/webp' ? 'webp'
        : contentType === 'image/avif' ? 'avif'
          : contentType === 'image/gif' ? 'gif' : 'jpg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', image.length);
    res.setHeader('Content-Disposition', `attachment; filename="${title}.${extension}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(image);
  } catch (error) {
    console.error('Marketplace image download failed.', error);
    res.status(503).json({ error: "We couldn't download this image. Please try again.", code: 'IMAGE_DOWNLOAD_UNAVAILABLE' });
  }
});

app.get('/api/marketplace/featured', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await refreshActiveAdminIdentityValues();
    const rows = await getMarketplaceFeaturedPosts(48, req.authUser?.uid);
    const ids = rows.map(row => String(row.id));
    const interactions = await getMarketplaceViewerInteractions(ids, req.authUser?.uid);
    const items = rows.map(row => {
      const author = row.author as Record<string, unknown> || {};
      const post = snakeToCamel(row) as Record<string, unknown>;
      const id = String(post.id);
      return {
        ...post,
        id,
        title: String(post.title || 'Untitled atelier listing'),
        authorId: String(post.authorId || ''),
        authorName: getPublicAuthorName(author),
        authorRole: author.role === 'fabric_seller' ? 'fabric_seller' : 'tailor',
        authorHandle: String(author.handle || '@atelier_member'),
        authorAvatar: String(author.avatar_url || ''),
        authorLocation: author.location || {},
        authorWhatsapp: String(author.whatsapp_number || ''),
        isPromoted: post.isPromoted === true || author.is_promoted === true,
        likes: interactions.likes.has(id) && req.authUser ? [req.authUser.uid] : [],
        saves: interactions.saves.has(id) && req.authUser ? [req.authUser.uid] : [],
        likeCount: Number(post.likeCount) || 0,
        saveCount: Number(post.saveCount) || 0,
        imageAlt: typeof post.imageAlt === 'string' ? post.imageAlt.trim() : '',
      };
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(items);
  } catch (error) {
    console.error('Unable to load featured marketplace listings.', error);
    res.status(503).json({ error: 'Featured listings could not be loaded right now.' });
  }
});

app.get('/api/marketplace/trending', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : 'TRENDING_NOW';
  const scopeType = typeof req.query.scopeType === 'string' ? req.query.scopeType : 'global';
  const rawScopeValue = typeof req.query.scopeValue === 'string' ? req.query.scopeValue : '';
  const scopeValue = scopeType === 'global' ? 'global' : listingText(rawScopeValue, 80).toLowerCase();
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 12;

  if (!MARKETPLACE_TREND_CATEGORIES.has(category as MarketplaceTrendCategory)
    || !MARKETPLACE_TREND_SCOPES.has(scopeType)
    || (scopeType !== 'global' && !scopeValue)
    || (scopeType === 'global' && rawScopeValue && rawScopeValue !== 'global')
    || !Number.isInteger(limit) || limit < 1 || limit > 48) {
    res.status(400).json({ error: 'Choose a valid trend category, scope, and page size.' });
    return;
  }

  try {
    await refreshActiveAdminIdentityValues();
    const result = await getMarketplaceTrendingPage({
      category: category as MarketplaceTrendCategory,
      scopeType: scopeType as 'global' | 'region' | 'category' | 'style',
      scopeValue,
      limit,
      viewerId: req.authUser?.uid,
    });
    const postIds = result.rows.map(row => String(row.id));
    const sellerIds = result.rows.map(row => String(row.author_id || '')).filter(Boolean);
    const [interactionResult, listingReviewResult, sellerReviewResult] = await Promise.allSettled([
      getMarketplaceViewerInteractions(postIds, req.authUser?.uid),
      getMarketplaceReviewSummaries('listing', postIds),
      getMarketplaceReviewSummaries('seller', sellerIds),
    ]);
    const interactions = interactionResult.status === 'fulfilled'
      ? interactionResult.value
      : { likes: new Set<string>(), saves: new Set<string>() };
    const listingReviews = listingReviewResult.status === 'fulfilled' ? listingReviewResult.value : new Map<string, ProfileRecord>();
    const sellerReviews = sellerReviewResult.status === 'fulfilled' ? sellerReviewResult.value : new Map<string, ProfileRecord>();
    if (interactionResult.status === 'rejected'
      || listingReviewResult.status === 'rejected'
      || sellerReviewResult.status === 'rejected') {
      console.warn('Marketplace trend enrichment is temporarily unavailable; returning listings without some account or review details.', {
        interactions: interactionResult.status === 'rejected' ? interactionResult.reason : undefined,
        listingReviews: listingReviewResult.status === 'rejected' ? listingReviewResult.reason : undefined,
        sellerReviews: sellerReviewResult.status === 'rejected' ? sellerReviewResult.reason : undefined,
      });
    }
    const items = result.rows.map(row => {
      const author = row.author as Record<string, unknown> || {};
      const post = snakeToCamel(row) as Record<string, unknown>;
      const id = String(post.id);
      const listingReview = listingReviews.get(id);
      const sellerReview = sellerReviews.get(String(post.authorId || ''));
      return {
        ...post,
        id,
        title: String(post.title || 'Untitled atelier listing'),
        authorId: String(post.authorId || ''),
        authorName: getPublicAuthorName(author),
        authorRole: author.role === 'fabric_seller' ? 'fabric_seller' : 'tailor',
        authorHandle: String(author.handle || '@atelier_member'),
        authorAvatar: String(author.avatar_url || ''),
        authorLocation: author.location || {},
        authorWhatsapp: String(author.whatsapp_number || ''),
        isPromoted: post.isPromoted === true || author.is_promoted === true,
        likes: interactions.likes.has(id) && req.authUser ? [req.authUser.uid] : [],
        saves: interactions.saves.has(id) && req.authUser ? [req.authUser.uid] : [],
        likeCount: Number(post.likeCount) || 0,
        saveCount: Number(post.saveCount) || 0,
        rating: Number(listingReview?.average) || 0,
        ratingCount: Number(listingReview?.count) || 0,
        confidenceAdjustedRating: listingReview?.confidenceAdjustedRating ?? null,
        sellerRating: Number(sellerReview?.average) || 0,
        sellerReviewCount: Number(sellerReview?.count) || 0,
        sellerConfidenceAdjustedRating: sellerReview?.confidenceAdjustedRating ?? null,
        trendScore: Number(post.trendScore) || 0,
        trendConfidence: Number(post.trendConfidence) || 0,
      };
    });
    setMarketplaceResponseCacheHeaders(req, res);
    res.json({
      items,
      category,
      scopeType,
      scopeValue,
      fallback: result.fallback,
      fallbackMessage: result.fallbackMessage,
      computedAt: result.computedAt,
    });
  } catch (error) {
    console.error('Unable to load marketplace trends.', error);
    res.status(503).json({ error: 'Marketplace trends could not be loaded right now. Please retry.' });
  }
});

app.post('/api/marketplace/events', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const listingId = typeof req.body?.listingId === 'string' ? req.body.listingId.trim() : '';
  const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : '';
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const recommendation = req.body?.recommendation;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listingId)
    || !SERVER_RECORDED_ENGAGEMENT_TYPES.has(eventType as MarketplaceEngagementEventType)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    res.status(400).json({ error: 'A valid listing, supported event, and session are required.' });
    return;
  }
  if (eventType === 'IMPRESSION'
    && (!recommendation || typeof recommendation !== 'object'
      || !['for_you', 'trending', 'category', 'search'].includes(recommendation.feedName)
      || !Number.isInteger(recommendation.rankedPosition)
      || recommendation.rankedPosition < 1 || recommendation.rankedPosition > 10000
      || (recommendation.reasonCode !== undefined
        && (typeof recommendation.reasonCode !== 'string' || recommendation.reasonCode.length > 80)))) {
    res.status(400).json({ error: 'A recommendation impression requires valid feed, position and reason metadata.' });
    return;
  }
  if (eventType !== 'IMPRESSION' && recommendation !== undefined) {
    res.status(400).json({ error: 'Recommendation metadata is only valid for impression events.' });
    return;
  }
  if (/\b(bot|crawler|spider|headlesschrome|scrapy|curl|wget)\b/i.test(req.get('user-agent') || '')) {
    res.status(204).send();
    return;
  }
  if (eventType === 'HIDE' && !req.authUser) {
    res.status(401).json({ error: 'Sign in to hide a listing.' });
    return;
  }
  if (req.authUser) {
    const profile = await getProfile(req.authUser.uid);
    if (!profile || profile.is_blocked === true) {
      res.status(403).json({ error: 'This account cannot record marketplace activity.' });
      return;
    }
  }

  const sessionHash = createHash('sha256').update(`marketplace-session:${sessionId}`).digest('hex');
  try {
    let outcome: Awaited<ReturnType<typeof recordMarketplaceEngagementEvent>>;
    const logMarketplaceActivity = async () => {
      const listing = await getPost(listingId);
      const author = listing?.author as Record<string, unknown> | undefined;
      const labels: Record<string, string> = {
        IMPRESSION: 'Listing appeared in a marketplace feed.',
        VIEW: 'Listing viewed.',
        LIKE: 'Listing liked.',
        SAVE: 'Listing saved.',
        SHARE: 'Listing shared.',
        ENQUIRY: 'Listing enquiry initiated.',
        HIDE: 'Listing hidden from recommendations.',
        REPORT: 'Listing reported.',
        CREATION: 'Listing created.',
      };
      await recordSiteActivity({
        eventType: `listing_${eventType.toLowerCase()}`,
        summary: labels[eventType] || 'Marketplace listing activity.',
        actorId: req.authUser?.uid || null,
        targetUserId: listing?.author_id ? String(listing.author_id) : null,
        listingId,
        listingTitle: String(listing?.title || ''),
        listingHandle: String(author?.handle || ''),
        metadata: recommendation && eventType === 'IMPRESSION'
          ? {
              feed: String(recommendation.feedName),
              position: Number(recommendation.rankedPosition),
            }
          : {},
      });
    };
    if (eventType === 'IMPRESSION') {
      try {
        outcome = await recordMarketplaceRecommendationImpression({
          listingId,
          userId: req.authUser?.uid || null,
          sessionHash,
          feedName: recommendation.feedName,
          rankedPosition: recommendation.rankedPosition,
          reasonCode: recommendation.reasonCode,
        });
      } catch (error) {
        if (!isMissingRpcFunction(error, 'record_marketplace_recommendation_impression')) throw error;
        console.warn('Recommendation impression tracking is not migrated; recording the base marketplace impression instead.');
        try {
          outcome = await recordMarketplaceEngagementEvent({
            listingId,
            eventType: 'IMPRESSION',
            actorId: req.authUser?.uid || null,
            sessionHash,
          });
        } catch (fallbackError) {
          if (!isMissingRpcFunction(fallbackError, 'record_marketplace_engagement_event')) throw fallbackError;
          console.warn('Marketplace engagement tracking is not migrated; skipping impression event.');
          outcome = 'recorded';
        }
      }
    } else {
      try {
        outcome = await recordMarketplaceEngagementEvent({
          listingId,
          eventType: eventType as MarketplaceEngagementEventType,
          actorId: req.authUser?.uid || null,
          sessionHash,
        });
      } catch (error) {
        if (!isMissingRpcFunction(error, 'record_marketplace_engagement_event')) throw error;
        console.warn('Marketplace engagement tracking is not migrated; retaining the activity in the admin log.');
        outcome = 'recorded';
      }
    }
    if (outcome === 'rate_limited') {
      res.status(429).json({ error: 'Too many marketplace events. Please try again shortly.' });
      return;
    }
    if (outcome === 'ineligible') {
      res.status(404).json({ error: 'That listing is not currently eligible for marketplace activity.' });
      return;
    }
    if (outcome === 'recorded') await logMarketplaceActivity();
    res.status(outcome === 'recorded' ? 201 : 200).json({ recorded: outcome === 'recorded' });
  } catch (error) {
    console.error('Unable to record marketplace activity.', error);
    res.status(503).json({
      error: 'Marketplace activity is temporarily unavailable.',
      code: 'MARKETPLACE_ACTIVITY_UNAVAILABLE',
    });
  }
});

app.post('/api/marketplace/search-events', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const searchText = listingText(req.body?.searchText, 80);
  const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : '';
  const listingId = typeof req.body?.listingId === 'string' ? req.body.listingId.trim() : '';
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const resultCount = req.body?.resultCount;
  const validListingId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listingId);
  const validSessionId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId);
  const validEvent = ['impression', 'click', 'save', 'enquiry'].includes(eventType);
  const validResultCount = Number.isInteger(resultCount) && resultCount >= 0 && resultCount <= 10000;
  if (searchText.length < 2 || !validEvent || !validSessionId
    || (eventType === 'impression' && (!validResultCount || listingId))
    || (eventType !== 'impression' && (!validListingId || resultCount !== undefined))) {
    res.status(400).json({ error: 'A valid search term, event, session, and event details are required.' });
    return;
  }
  if (/\b(bot|crawler|spider|headlesschrome|scrapy|curl|wget)\b/i.test(req.get('user-agent') || '')) {
    res.status(204).send();
    return;
  }
  if (req.authUser) {
    const profile = await getProfile(req.authUser.uid);
    if (!profile || profile.is_blocked === true) {
      res.status(403).json({ error: 'This account cannot record marketplace activity.' });
      return;
    }
  }

  const sessionHash = createHash('sha256').update(`marketplace-search-session:${sessionId}`).digest('hex');
  try {
    await recordMarketplaceSearchAuditEvent({
      searchText,
      eventType: eventType as 'impression' | 'click' | 'save' | 'enquiry',
      sessionHash,
      ...(validListingId ? { listingId } : {}),
      ...(eventType === 'impression' ? { resultCount: resultCount as number } : {}),
    });
    const listing = validListingId ? await getPost(listingId) : null;
    const author = listing?.author as Record<string, unknown> | undefined;
    const summaries: Record<string, string> = {
      impression: `Marketplace search performed (${resultCount} results).`,
      click: 'Marketplace search result opened.',
      save: 'Marketplace search result saved.',
      enquiry: 'Marketplace search result enquiry initiated.',
    };
    await recordSiteActivity({
      eventType: `search_${eventType}`,
      summary: summaries[eventType],
      actorId: req.authUser?.uid || null,
      targetUserId: listing?.author_id ? String(listing.author_id) : null,
      listingId: validListingId ? listingId : null,
      listingTitle: String(listing?.title || ''),
      listingHandle: String(author?.handle || ''),
      metadata: eventType === 'impression' ? { resultCount: Number(resultCount) } : {},
    });
    res.status(201).json({ recorded: true });
  } catch (error) {
    console.error('Unable to record marketplace search analytics.', error);
    res.status(503).json({ error: 'Search activity could not be recorded.' });
  }
});

app.post('/api/marketplace/profile-visit', optionalAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const sellerId = typeof req.body?.sellerId === 'string' ? req.body.sellerId.trim() : '';
  if (!isUuid(sellerId)) {
    res.status(400).json({ error: 'Choose a valid seller profile.' });
    return;
  }
  if (/\b(bot|crawler|spider|headlesschrome|scrapy|curl|wget)\b/i.test(req.get('user-agent') || '')) {
    res.status(204).send();
    return;
  }
  if (req.authUser?.uid === sellerId) {
    res.status(204).send();
    return;
  }
  try {
    await refreshActiveAdminIdentityValues();
    const seller = await readProfile(sellerId);
    if (!seller || !['tailor', 'fabric_seller'].includes(String(seller.role)) || !isPublicProfileVisible(seller)) {
      res.status(404).json({ error: 'That public seller profile could not be found.' });
      return;
    }
    await recordSiteActivity({
      eventType: 'seller_profile_viewed',
      summary: 'Merchant profile viewed.',
      actorId: req.authUser?.uid || null,
      targetUserId: sellerId,
      targetProfile: seller,
    });
    res.status(201).json({ recorded: true });
  } catch (error) {
    console.error('Seller profile activity could not be recorded.', error);
    res.status(503).json({ error: 'Seller profile activity is temporarily unavailable.' });
  }
});

app.post('/api/marketplace/whatsapp-contact', optionalAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const sellerId = typeof req.body?.sellerId === 'string' ? req.body.sellerId.trim() : '';
  const listingId = typeof req.body?.listingId === 'string' ? req.body.listingId.trim() : '';
  const source = typeof req.body?.source === 'string' ? req.body.source : '';
  const allowedSources = new Set(['listing', 'seller_profile', 'style_reference', 'story_reply', 'direct_message']);
  if (!isUuid(sellerId) || !allowedSources.has(source) || (listingId && !isUuid(listingId))) {
    res.status(400).json({ error: 'A valid merchant, contact source, and optional listing are required.' });
    return;
  }
  if (/\b(bot|crawler|spider|headlesschrome|scrapy|curl|wget)\b/i.test(req.get('user-agent') || '')) {
    res.status(204).send();
    return;
  }
  if (req.authUser && !await enforceAbuseLimit(req, res, 'whatsapp_contact', sellerId)) return;
  try {
    await refreshActiveAdminIdentityValues();
    const seller = await readProfile(sellerId);
    if (!seller || !['tailor', 'fabric_seller'].includes(String(seller.role)) || !isPublicProfileVisible(seller)) {
      res.status(404).json({ error: 'That public merchant could not be found.' });
      return;
    }
    let listing: Record<string, unknown> | null = null;
    if (listingId) {
      listing = await getPost(listingId);
      if (!listing || String(listing.author_id) !== sellerId
        || listing.status !== 'published' || listing.moderation_status !== 'approved' || listing.deleted_at) {
        res.status(404).json({ error: 'That merchant listing could not be found.' });
        return;
      }
    }
    await recordSiteActivity({
      eventType: 'whatsapp_contact_clicked',
      summary: `Client opened the merchant's WhatsApp contact from ${source.replaceAll('_', ' ')}.`,
      actorId: req.authUser?.uid || null,
      targetUserId: sellerId,
      targetProfile: seller,
      listingId: listing ? listingId : null,
      listingTitle: String(listing?.title || ''),
      listingHandle: String(seller.handle || ''),
      metadata: { source },
    });
    res.status(201).json({ recorded: true });
  } catch (error) {
    console.error('Merchant WhatsApp contact activity could not be recorded.', error);
    res.status(503).json({ error: 'Merchant contact activity is temporarily unavailable.' });
  }
});

async function listAllAuthUsers() {
  const users = [];
  let pageToken: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

app.get('/api/users', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await refreshActiveAdminIdentityValues();
    if (supabaseDataEnabled) {
      const profiles = await getUsers();
      const users = profiles.filter(profile => isPublicProfileVisible(profile as Record<string, unknown>)).map(profile => {
        const role = ['tailor', 'fabric_seller', 'buyer', 'admin'].includes(String(profile.role)) ? String(profile.role) : 'buyer';
        const name = String(profile.name || 'Atelier Member');
        return {
          id: String(profile.id), email: '', name, role: role as UserRole,
          phone: '', countryCode: '',
          location: getPublicSellerLocation(profile),
          whatsappNumber: String(profile.whatsapp_number || ''), shopName: String(profile.shop_name || ''), bio: String(profile.bio || ''),
          handle: String(profile.handle || `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'atelier_member'}`),
          avatarUrl: String(profile.avatar_url || ''), isPromoted: profile.is_promoted === true, isBlocked: profile.is_blocked === true,
          promotionExpiresAt: profile.promotion_expires_at ? String(profile.promotion_expires_at) : undefined,
          promotionTargeting: profile.promotion_targeting && typeof profile.promotion_targeting === 'object' ? profile.promotion_targeting : undefined,
          followers: Array.isArray(profile.followers) ? profile.followers.filter((value): value is string => typeof value === 'string') : [],
          createdAt: String(profile.created_at || new Date().toISOString()),
        };
      });
      res.json(users);
      return;
    }

    const profileSnapshot = await firestore.collection('profiles').get();
    let authUsers: Awaited<ReturnType<typeof listAllAuthUsers>> = [];
    try {
      authUsers = await listAllAuthUsers();
    } catch (error) {
      console.warn('Firebase Auth unavailable; serving profile-backed users.', error);
    }
    const blockedProfileIds = new Set(profileSnapshot.docs
      .filter(doc => doc.data().isBlocked === true || doc.data().is_blocked === true)
      .map(doc => doc.id));
    const profiles = new Map(profileSnapshot.docs.map(doc => [doc.id, doc.data() as Record<string, unknown>]));
    const userRecords = authUsers.length > 0
      ? authUsers.filter(user => !blockedProfileIds.has(user.uid) && !user.disabled)
      : profileSnapshot.docs.filter(doc => !blockedProfileIds.has(doc.id)).map(doc => ({
      uid: doc.id,
      email: '',
      displayName: '',
      phoneNumber: '',
      photoURL: '',
      disabled: false,
      customClaims: {},
      metadata: { creationTime: undefined },
    }));
    const users = userRecords.map(authUser => {
      const profile = profiles.get(authUser.uid) || {};
      const role = ['tailor', 'fabric_seller', 'buyer', 'admin'].includes(String(profile.role)) ? profile.role : 'buyer';
      const name = String(profile.name || authUser.displayName || authUser.email?.split('@')[0] || 'Atelier Member');
      return {
        id: authUser.uid,
        email: '',
        name,
        role,
        phone: '',
        countryCode: String(profile.countryCode || ''),
        location: {
          country: typeof (profile.location as Record<string, unknown> | undefined)?.country === 'string' ? String((profile.location as Record<string, unknown>).country) : '',
          countryCode: typeof (profile.location as Record<string, unknown> | undefined)?.countryCode === 'string' ? String((profile.location as Record<string, unknown>).countryCode) : '',
          state: typeof (profile.location as Record<string, unknown> | undefined)?.state === 'string' ? String((profile.location as Record<string, unknown>).state) : '',
          city: typeof (profile.location as Record<string, unknown> | undefined)?.city === 'string' ? String((profile.location as Record<string, unknown>).city) : '',
          verificationStatus: 'needs_confirmation',
        },
        whatsappNumber: String(profile.whatsappNumber || ''),
        shopName: String(profile.shopName || ''),
        bio: String(profile.bio || ''),
        handle: String(profile.handle || `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'atelier_member'}`),
        avatarUrl: String(profile.avatarUrl || authUser.photoURL || ''),
        isPromoted: profile.isPromoted === true,
        isBlocked: profile.isBlocked === true || authUser.disabled === true,
        followers: Array.isArray(profile.followers) ? profile.followers.filter((value): value is string => typeof value === 'string') : [],
        createdAt: String(profile.createdAt || authUser.metadata.creationTime || new Date().toISOString()),
      };
    });

    res.json(users.filter(user => isPublicProfileVisible(user as Record<string, unknown>)));
  } catch (error) {
    console.error('Unable to load registered users', error);
    res.status(503).json({ error: 'Registered-user data is temporarily unavailable. Please try again shortly.' });
  }
});

app.post('/api/assistant/command', async (req: Request, res: Response) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 500) : '';
  const conversation = Array.isArray(req.body?.conversation)
    ? req.body.conversation
      .filter((message: unknown): message is LuminaConversationMessage => (
        Boolean(message)
        && typeof message === 'object'
        && ((message as LuminaConversationMessage).role === 'user' || (message as LuminaConversationMessage).role === 'assistant')
        && typeof (message as LuminaConversationMessage).text === 'string'
      ))
      .slice(-20)
    : [];
  if (!prompt) {
    res.status(400).json({ error: 'Tell Lumina what you would like to know.' });
    return;
  }
  try {
    const normalized = normalizeAdminAiPrompt(prompt);
    const [profiles, posts] = await Promise.all([getUsers(), getPosts(1000)]);
    const publicContext = buildPublicLuminaContext(profiles, posts, isPublicProfileVisible);
    const sellers = publicContext.users;
    if (!gemini) {
      console.error('Lumina request rejected because GEMINI_API_KEY is not configured.');
      res.status(503).json({ error: 'Lumina is not connected to Gemini on the server yet. Add GEMINI_API_KEY and redeploy the API.' });
      return;
    }
    const generatedMessage = await generateLuminaMessage(prompt, publicContext, conversation);
    const ignoredTerms = new Set([
      'how', 'many', 'much', 'does', 'do', 'has', 'have', 'on', 'their', 'the', 'post', 'posts',
      'listing', 'listings', 'location', 'where', 'is', 'are', 'me', 'please', 'merchant', 'merchants',
      'seller', 'sellers', 'tailor', 'tailors', 'fabric', 'shop', 'account', 'accounts', 'about',
      'total', 'published', 'live', 'and', 'or', 'in', 'of', 'tell', 'find', 'show', 'open',
    ]);
    const terms = normalized.split(/\s+/)
      .map(word => word.replace(/^@/, '').replace(/['’]s$/, ''))
      .filter(word => word.length > 1 && !ignoredTerms.has(word) && !/^\d+$/.test(word));
    const matches = sellers
      .map(profile => {
        const location = profile.location && typeof profile.location === 'object'
          ? profile.location as Record<string, unknown>
          : {};
        const values = [profile.name, profile.handle, profile.shopName, location.city, location.state, location.country]
          .map(value => normalizeAdminAiPrompt(String(value || '')))
          .filter(Boolean);
        const closeEnough = terms.length > 0 && terms.every(term => values.some(value => (
          value.includes(term) || editDistance(term, value) <= Math.max(2, Math.ceil(term.length * 0.4))
        )));
        const score = terms.reduce((total, term) => total + Math.min(...values.map(value => value.includes(term) ? 0 : editDistance(term, value))), 0);
        return { profile, closeEnough, score };
      })
      .filter(item => item.closeEnough)
      .sort((left, right) => left.score - right.score)
      .slice(0, 10)
      .map(item => item.profile);

    if (matches.length === 1) {
      const seller = matches[0];
      res.json({ kind: 'message', message: generatedMessage, targetId: String(seller.id), suggestions: ['Show this profile', 'Show all merchants', 'Find a tailor'] });
      return;
    }

    if (matches.length > 1) {
      res.json({ kind: 'results', message: generatedMessage, results: matches.map(profile => String(profile.id)), suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'] });
      return;
    }

    if (/\bhow many\b/.test(normalized) && /\bmerchant|merchants|seller|sellers|tailor|tailors\b/.test(normalized)) {
      const tailors = sellers.filter(profile => profile.role === 'tailor').length;
      const fabricSellers = sellers.filter(profile => profile.role === 'fabric_seller').length;
      res.json({ kind: 'analytics', message: generatedMessage, metrics: [{ label: 'Total merchants', value: sellers.length }, { label: 'Tailors', value: tailors }, { label: 'Fabric sellers', value: fabricSellers }], suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'] });
      return;
    }

    res.json({ kind: 'message', message: generatedMessage, suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'] });
  } catch (error) {
    console.error('Lumina live assistant request failed.', error);
    res.status(503).json({ error: 'Lumina could not read live marketplace data right now. Please try again.' });
  }
});

app.get('/api/admin/telemetry/providers', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    type ProviderMetric = {
      label: string;
      unit: string;
      available: boolean;
      usage?: { used: number; total: number; remaining: number; percentUsed: number };
      details?: string;
      raw?: Record<string, unknown>;
      metrics?: string;
      measurements?: Array<{ label: string; value: number; unit: string }>;
      analytics?: Array<{ label: string; endpoint: string; available: boolean; data?: unknown; details?: string }>;
    };
    const providerMetrics: Record<string, ProviderMetric> = {
      supabase: { label: 'Supabase', unit: 'GB', available: false },
      cloudinary: { label: 'Cloudinary', unit: 'GB', available: false },
      gemini: { label: 'Gemini API', unit: 'tokens', available: false },
    };
    const supabaseUrl = process.env.SUPABASE_URL?.trim();
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const supabaseProjectRef = process.env.SUPABASE_PROJECT_REF?.trim();
    const supabaseAccessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim();
    let metricsText: string | null = null;
    let managementUsageError: string | null = null;
    if (supabaseProjectRef && supabaseKey) {
      try {
        const credentials = Buffer.from(`service_role:${supabaseKey}`).toString('base64');
        const metricsResponse = await fetch(`https://${encodeURIComponent(supabaseProjectRef)}.supabase.co/customer/v1/privileged/metrics`, {
          headers: { Authorization: `Basic ${credentials}`, Accept: 'text/plain' },
        });
        if (metricsResponse.ok) {
          metricsText = await metricsResponse.text();
        } else {
          const errorBody = await metricsResponse.text().catch(() => '');
          managementUsageError = `Supabase Metrics API returned HTTP ${metricsResponse.status}${errorBody ? `: ${errorBody.slice(0, 160)}` : '.'}`;
        }
      } catch {
        managementUsageError = 'Supabase Metrics API could not be reached.';
      }
    } else {
      managementUsageError = 'SUPABASE_PROJECT_REF and SUPABASE_SERVICE_ROLE_KEY are not configured.';
    }
    const measurements: Array<{ label: string; value: number; unit: string }> = [];
    const analytics: Array<{ label: string; endpoint: string; available: boolean; data?: unknown; details?: string }> = [];
    if (metricsText) {
      const metricAliases: Array<{ label: string; unit: string; names: string[]; divisor?: number }> = [
        { label: 'Database size', unit: 'GB', names: ['pg_database_size_bytes', 'supabase_db_size_bytes'], divisor: 1_073_741_824 },
        { label: 'Active connections', unit: 'connections', names: ['pg_stat_database_numbackends', 'pg_stat_database_numbackends_total'] },
        { label: 'Transactions committed', unit: 'transactions', names: ['pg_stat_database_xact_commit', 'pg_stat_database_xact_commit_total'] },
        { label: 'Transactions rolled back', unit: 'transactions', names: ['pg_stat_database_xact_rollback', 'pg_stat_database_xact_rollback_total'] },
        { label: 'Blocks read', unit: 'blocks', names: ['pg_stat_database_blks_read', 'pg_stat_database_blks_read_total'] },
        { label: 'Blocks cache hit', unit: 'blocks', names: ['pg_stat_database_blks_hit', 'pg_stat_database_blks_hit_total'] },
      ];
      const lines = metricsText.split(/\r?\n/);
      for (const alias of metricAliases) {
        const line = lines.find(candidate => alias.names.some(name => candidate.startsWith(`${name}{`) || candidate.startsWith(`${name} `)));
        if (!line) continue;
        const valueMatch = line.match(/\s(-?(?:\d+(?:\.\d+)?|Inf|NaN))\s*$/);
        if (!valueMatch) continue;
        const value = Number(valueMatch[1]);
        if (!Number.isFinite(value)) continue;
        measurements.push({ label: alias.label, value: alias.divisor ? value / alias.divisor : value, unit: alias.unit });
      }
      if (supabaseProjectRef && supabaseAccessToken) {
        const analyticsEndpoints = [
          { label: 'API request counts', path: 'usage.api-counts' },
          { label: 'Edge Function statistics', path: 'functions.combined-stats' },
        ];
        for (const endpoint of analyticsEndpoints) {
          const path = `/v1/projects/${encodeURIComponent(supabaseProjectRef)}/analytics/endpoints/${endpoint.path}`;
          try {
            const response = await fetch(`https://api.supabase.com${path}`, {
              headers: { Authorization: `Bearer ${supabaseAccessToken}`, Accept: 'application/json' },
            });
            const body = await response.text();
            let data: unknown;
            try {
              data = JSON.parse(body);
            } catch {
              data = body.slice(0, 10_000);
            }
            analytics.push({
              label: endpoint.label,
              endpoint: path,
              available: response.ok,
              data: response.ok ? data : undefined,
              details: response.ok ? undefined : `Supabase Analytics API returned HTTP ${response.status}.`,
            });
          } catch {
            analytics.push({ label: endpoint.label, endpoint: path, available: false, details: 'Supabase Analytics API could not be reached.' });
          }
        }
      } else {
        analytics.push({
          label: 'Management Analytics',
          endpoint: '/v1/projects/{project-ref}/analytics/endpoints/*',
          available: false,
          details: 'SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN are required for Management Analytics.',
        });
      }
    }
    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      let storageError: Error | null = null;
      let dbError: Error | null = null;
      try {
        storageError = (await supabase.storage.listBuckets()).error;
      } catch {
        storageError = new Error('Storage quota unavailable');
      }
      try {
        dbError = (await supabase.from('profiles').select('id', { count: 'exact', head: true })).error;
      } catch {
        dbError = new Error('Database usage unavailable');
      }
      providerMetrics.supabase = {
        label: 'Supabase',
        unit: 'GB',
        available: Boolean(metricsText),
        details: metricsText
          ? 'Live Supabase Metrics API connected. Project quota and billing limits are not included in this feed.'
          : managementUsageError || (!storageError && !dbError
            ? 'Supabase is connected, but project usage is unavailable.'
            : 'Supabase connectivity check failed; project quota is unavailable.'),
        ...(metricsText ? { metrics: metricsText.slice(0, 200_000), measurements } : {}),
        analytics,
      };
    }

    if (cloudinaryConfigured) {
      const cloudinaryMetrics = await cloudinary.api.usage({ resource_type: 'image' }).catch(() => null);
      const cloudinaryUsage = cloudinaryMetrics && typeof cloudinaryMetrics === 'object'
        ? (cloudinaryMetrics as Record<string, unknown>)
        : null;
      const used = typeof cloudinaryUsage?.credits_usage === 'number'
        ? Number(cloudinaryUsage.credits_usage)
        : null;
      const limit = typeof cloudinaryUsage?.credits_limit === 'number'
        ? Number(cloudinaryUsage.credits_limit)
        : null;
      const remaining = used !== null && limit !== null ? Math.max(limit - used, 0) : null;
      providerMetrics.cloudinary = {
        label: 'Cloudinary',
        unit: 'credits',
        available: used !== null && limit !== null,
        usage: used !== null && limit !== null ? { used, total: limit, remaining: Math.max(limit - used, 0), percentUsed: limit > 0 ? Number(((used / limit) * 100).toFixed(2)) : 0 } : undefined,
        details: used !== null && limit !== null
          ? `${used} used of ${limit} credits.`
          : 'Cloudinary quota is not available from the current account configuration.',
      };
    }

    if (process.env.GEMINI_API_KEY) {
      providerMetrics.gemini = {
        label: 'Gemini API',
        unit: 'tokens',
        available: true,
        usage: {
          used: geminiUsageTracker.usedTokens,
          total: geminiUsageTracker.limitTokens,
          remaining: Math.max(geminiUsageTracker.limitTokens - geminiUsageTracker.usedTokens, 0),
          percentUsed: geminiUsageTracker.limitTokens > 0
            ? Number(((geminiUsageTracker.usedTokens / geminiUsageTracker.limitTokens) * 100).toFixed(2))
            : 0,
        },
        details: 'Application-side token estimate since the last server restart; not provider billing or quota data.',
      };
    }

    res.json({ ok: true, providers: providerMetrics, updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Provider telemetry could not be loaded.', error);
    res.status(503).json({ error: 'Provider telemetry is temporarily unavailable.' });
  }
});

app.get('/api/admin/users', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    if (!supabaseDataEnabled) {
      const [profileSnapshot, authUsers] = await Promise.all([
        firestore.collection('profiles').get(),
        listAllAuthUsers(),
      ]);
      const profiles = new Map(profileSnapshot.docs.map(doc => [doc.id, doc.data() as Record<string, unknown>]));
      res.json(authUsers.map(authUser => {
        const profile = profiles.get(authUser.uid) || {};
        const claims = (authUser.customClaims || {}) as Record<string, unknown>;
        const isSuperAdmin = authUser.email?.trim().toLowerCase() === 'fountainsdata234@gmail.com';
        const name = String(profile.name || authUser.displayName || authUser.email?.split('@')[0] || 'Atelier Member');
        return {
          id: authUser.uid,
          email: authUser.email || '',
          name,
          role: profile.role === 'admin' || isSuperAdmin || claims.admin === true || claims.role === 'admin'
            ? 'admin'
            : ['tailor', 'fabric_seller', 'buyer'].includes(String(profile.role)) ? profile.role : 'buyer',
          phone: String(profile.phone || authUser.phoneNumber || ''),
          countryCode: String(profile.countryCode || ''),
          location: profile.location && typeof profile.location === 'object' ? profile.location : { country: '', state: '', city: '' },
          whatsappNumber: String(profile.whatsappNumber || ''),
          shopName: String(profile.shopName || ''),
          bio: String(profile.bio || ''),
          handle: String(profile.handle || `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'atelier_member'}`),
          avatarUrl: String(profile.avatarUrl || authUser.photoURL || ''),
          isPromoted: profile.isPromoted === true,
          isBlocked: profile.isBlocked === true || authUser.disabled === true,
          isWarned: profile.isWarned === true,
          warningNote: String(profile.warningNote || ''),
          followers: Array.isArray(profile.followers) ? profile.followers.filter((value): value is string => typeof value === 'string') : [],
          createdAt: String(profile.createdAt || authUser.metadata.creationTime || new Date().toISOString()),
          isSuperAdmin,
          addedByEmail: String(profile.addedByEmail || ''),
        };
      }));
      return;
    }
    const profiles = await getUsers(true);
    const users = profiles.map(profile => {
      const email = String(profile.email || '');
      const name = String(profile.name || email.split('@')[0] || 'Atelier Member');
      const role = profile.role === 'admin' ? 'admin' : ['tailor', 'fabric_seller', 'buyer'].includes(String(profile.role)) ? String(profile.role) : 'buyer';
      return {
        id: String(profile.id), email, name, role: role as UserRole,
        phone: String(profile.phone || ''), countryCode: String(profile.country_code || ''),
        location: profile.location && typeof profile.location === 'object' ? profile.location : { country: '', state: '', city: '' },
        whatsappNumber: String(profile.whatsapp_number || ''), shopName: String(profile.shop_name || ''), bio: String(profile.bio || ''),
        handle: String(profile.handle || `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'atelier_member'}`),
        avatarUrl: String(profile.avatar_url || ''), isPromoted: profile.is_promoted === true, isBlocked: profile.is_blocked === true,
        isWarned: profile.is_warned === true, warningNote: String(profile.warning_note || ''),
        followers: Array.isArray(profile.followers) ? profile.followers.filter((value): value is string => typeof value === 'string') : [],
        createdAt: String(profile.created_at || new Date().toISOString()), isSuperAdmin: profile.is_super_admin === true,
        addedByEmail: String(profile.added_by_email || ''),
      };
    });

    app.post('/api/assistant/command', async (req: Request, res: Response) => {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 500) : '';
      if (!prompt) {
        res.status(400).json({ error: 'Tell Lumina what you would like to know.' });
        return;
      }

      const normalized = normalizeAdminAiPrompt(prompt);
      const [profiles, posts] = await Promise.all([getUsers(), getPosts(1000)]);
      const publicContext = buildPublicLuminaContext(profiles, posts, isPublicProfileVisible);
      const sellers = publicContext.users;
      const sellerTerms = new Set([
        'how', 'many', 'much', 'does', 'do', 'has', 'have', 'on', 'their', 'the', 'post', 'posts',
        'listing', 'listings', 'location', 'where', 'is', 'are', 'me', 'please', 'merchant', 'merchants',
        'seller', 'sellers', 'tailor', 'tailors', 'fabric', 'shop', 'account', 'accounts', 'about',
        'total', 'published', 'live', 'and', 'or', 'in', 'of', 'tell', 'find', 'show', 'open',
      ]);
      const terms = normalized.split(/\s+/)
        .map(word => word.replace(/^@/, '').replace(/['’]s$/, ''))
        .filter(word => word.length > 1 && !sellerTerms.has(word) && !/^\d+$/.test(word));
      const sellerMatches = sellers
        .map(profile => {
          const location = profile.location && typeof profile.location === 'object'
            ? profile.location as Record<string, unknown>
            : {};
          const values = [profile.name, profile.handle, profile.shopName, location.city, location.state, location.country]
            .map(value => normalizeAdminAiPrompt(String(value || '')))
            .filter(Boolean);
          const score = terms.reduce((total, term) => total + Math.min(...values.map(value => (
            value.includes(term) ? 0 : editDistance(term, value)
          ))), 0);
          const closeEnough = terms.length > 0 && terms.every(term => values.some(value => (
            value.includes(term) || editDistance(term, value) <= Math.max(2, Math.ceil(term.length * 0.4))
          )));
          return { profile, score, closeEnough };
        })
        .filter(item => item.closeEnough)
        .sort((left, right) => left.score - right.score)
        .slice(0, 10)
        .map(item => item.profile);

      if (sellerMatches.length > 1) {
        res.json({
          kind: 'results',
          message: `I found ${sellerMatches.length} merchants that could match. Choose the right profile and I’ll check its live details.`,
          results: sellerMatches.map(profile => String(profile.id)),
          suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'],
        });
        return;
      }

      if (sellerMatches.length === 1) {
        const seller = sellerMatches[0];
        const sellerPosts = publicContext.listings.filter(post => post.authorId === seller.id);
        const location = seller.location && typeof seller.location === 'object'
          ? seller.location as Record<string, unknown>
          : {};
        const asksLocation = /\b(location|where|city|based|from)\b/.test(normalized);
        const asksPosts = /\b(post|posts|listing|listings|publish|published)\b/.test(normalized);
        const locationText = [location.city, location.state, location.country].map(value => String(value || '')).filter(Boolean).join(', ') || 'location not listed';
        const answer = asksLocation && asksPosts
          ? `${seller.name || seller.handle} is based in ${locationText} and has ${sellerPosts.length} public listings.`
          : asksLocation
            ? `${seller.name || seller.handle} is based in ${locationText} and has ${sellerPosts.length} public listings.`
            : asksPosts
              ? `${seller.name || seller.handle} has ${sellerPosts.length} public listings.`
              : `${seller.name || seller.handle} is based in ${locationText} and has ${sellerPosts.length} public listings.`;
        res.json({
          kind: 'message',
          message: `${answer} I checked the live marketplace records just now.`,
          targetId: String(seller.id),
          suggestions: ['Show this profile', 'Show all merchants', 'Find a tailor'],
        });
        return;
      }

      if (/\b(show|list|browse|find)\b/.test(normalized) && /\b(merchant|merchants|seller|sellers|tailor|tailors|artisan|artisans)\b/.test(normalized)) {
        const requestedRole = /\btailor/.test(normalized) ? 'tailor' : /\bfabric seller/.test(normalized) ? 'fabric_seller' : '';
        const matchingSellers = requestedRole ? sellers.filter(profile => profile.role === requestedRole) : sellers;
        res.json({
          kind: 'results',
          message: matchingSellers.length
            ? `I found ${matchingSellers.length} live merchant profiles. Choose one to open it.`
            : 'I could not find any merchants in that category yet.',
          results: matchingSellers.slice(0, 10).map(profile => String(profile.id)),
          suggestions: ['How many merchants are there?', 'Find a tailor', 'Find a fabric seller'],
        });
        return;
      }

      if (/\bhow many\b/.test(normalized) && /\bmerchant|merchants|seller|sellers|tailor|tailors\b/.test(normalized)) {
        const tailors = sellers.filter(profile => profile.role === 'tailor').length;
        const fabricSellers = sellers.filter(profile => profile.role === 'fabric_seller').length;
        res.json({
          kind: 'analytics',
          message: `There are ${sellers.length} merchants on Fabsattire right now: ${tailors} tailors and ${fabricSellers} fabric sellers.`,
          metrics: [{ label: 'Total merchants', value: sellers.length }, { label: 'Tailors', value: tailors }, { label: 'Fabric sellers', value: fabricSellers }],
          suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'],
        });
        return;
      }

      res.json({
        kind: 'message',
        message: 'I can check live merchant profiles, locations, posts, listings, and fabric options. Tell me a name, handle, city, or what you are looking for.',
        suggestions: ['Show all merchants', 'Find a tailor', 'Find a fabric seller'],
      });
    });

    app.post('/api/admin/ai/command', requireAuth, requireAdmin, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 500) : '';
      if (!prompt) {
        res.status(400).json({ error: 'Enter an instruction for the admin operator.' });
        return;
      }
      const normalized = normalizeAdminAiPrompt(prompt);
      const [profiles, posts] = await Promise.all([getUsers(true), getPosts(1000)]);
      const sellers = profiles.filter(profile => profile.role === 'tailor' || profile.role === 'fabric_seller');
      const contextTargetId = typeof req.body?.context?.targetId === 'string' ? req.body.context.targetId : '';
      const conversation = Array.isArray(req.body?.conversation)
        ? req.body.conversation
          .filter((message: unknown): message is { role: string; text: string } => (
            Boolean(message)
            && typeof message === 'object'
            && typeof (message as { role?: unknown }).role === 'string'
            && typeof (message as { text?: unknown }).text === 'string'
          ))
          .slice(-20)
          .map((message: { role: string; text: string }) => ({ role: message.role === 'admin' ? 'user' : 'model', text: message.text.slice(0, 2_000) }))
        : [];
      const memories = Array.isArray(req.body?.memories)
        ? req.body.memories
          .filter((memory: unknown): memory is string => typeof memory === 'string')
          .map((memory: string) => memory.trim().slice(0, 500))
          .filter(Boolean)
          .slice(-200)
        : [];
      const getValue = (record: Record<string, unknown>, ...keys: string[]) => keys.map(key => record[key]).find(value => value !== undefined && value !== null);
      const requestedCount = Number(normalized.match(/\b(\d+)\b/)?.[1] || 0);
      const isSellerQuery = normalized.includes('seller')
        || normalized.includes('tailor')
        || normalized.includes('merchant');
      const isListingQuery = normalized.includes('listing') || normalized.includes('post');
      const isAnalyticsQuery = normalized.includes('analytics')
        || normalized.includes('overview')
        || normalized.includes('stats')
        || normalized.includes('statistics')
        || normalized.includes('how many')
        || normalized.includes('top');
      const merchantQuestionWords = new Set([
        'how', 'many', 'much', 'does', 'do', 'has', 'have', 'on', 'their', 'the', 'names',
        'name', 'handle', 'handles', 'with', 'for', 'me', 'please', 'merchant', 'merchants',
        'seller', 'sellers', 'tailor', 'tailors', 'fabric', 'shop', 'account', 'accounts',
        'post', 'posts', 'listing', 'listings', 'like', 'likes', 'rating', 'ratings',
        'review', 'reviews', 'published', 'live', 'total', 'show', 'tell', 'about',
        'or', 'and', 'in', 'of', 'their',
      ]);
      const merchantQuestionTerms = normalized.split(/\s+/)
        .map(word => word.replace(/^@/, '').replace(/['’]s$/, ''))
        .filter(word => word.length > 1 && !merchantQuestionWords.has(word) && !/^\d+$/.test(word));
      const looksLikeSellerLookup = /\b(find|locate|where is|who is|open|go to|navigate to)\b/.test(normalized)
        && merchantQuestionTerms.length > 0
        && !isListingQuery;
      const isMerchantQuestion = /\b(?:how many|how much|does|do|has|have|tell me|show me)\b/.test(normalized)
        && (normalized.includes('merchant') || normalized.includes('seller') || normalized.includes('tailor')
          || normalized.includes('post') || normalized.includes('listing') || normalized.includes('like')
          || normalized.includes('rating') || normalized.includes('review') || merchantQuestionTerms.length > 0);
      const isSiteQuestion = /\b(what|which|who|how|where|when|why|can|is|are|tell)\b/.test(normalized);
      const isMutationCommand = normalized.includes('block')
        || normalized.includes('warn')
        || normalized.includes('promote')
        || normalized.includes('broadcast')
        || normalized.includes('announce')
        || normalized.includes('announcement')
        || (isListingQuery && (
          normalized.includes('pause')
          || normalized.includes('archive')
          || normalized.includes('approve')
          || normalized.includes('reject')
        ));
      const isExplicitLookupCommand = normalized.includes('search')
        || normalized.includes('find')
        || normalized.includes('lookup')
        || normalized.includes('show')
        || normalized.includes('open')
        || normalized.includes('profile')
        || normalized.includes('whatsapp')
        || ((normalized.includes('chat') || normalized.includes('message') || normalized.includes('contact')) && isSellerQuery)
        || (normalized.includes('top') && isSellerQuery)
        || (normalized.includes('new') && isSellerQuery)
        || (isListingQuery && (normalized.includes('search') || normalized.includes('find') || normalized.includes('show')));
      const navigationViews: Record<string, string> = {
        home: 'landing',
        landing: 'landing',
        marketplace: 'marketplace',
        market: 'marketplace',
        artisans: 'artisan',
        artisan: 'artisan',
        sellers: 'artisan',
        seller: 'artisan',
        messages: 'messages',
        inbox: 'messages',
        profile: 'profile',
        collections: 'collections',
        admin: 'admin',
        dashboard: 'dashboard',
      };
      const navigationTarget = Object.entries(navigationViews).find(([name]) => (
        normalized.match(new RegExp(`\\b(?:go|open|show|take me to|navigate to)\\s+(?:the\\s+)?${name}\\b`))
      ));
      if (navigationTarget) {
        res.json({
          kind: 'navigation',
          message: `Opening ${navigationTarget[0]} now.`,
          navigationView: navigationTarget[1],
        });
        return;
      }
      if (isMerchantQuestion || looksLikeSellerLookup) {
        const selectedSeller = sellers.find(profile => String(profile.id) === contextTargetId);
        let sellerMatches = selectedSeller ? [selectedSeller] : sellers.filter(profile => {
          const location = profile.location && typeof profile.location === 'object'
            ? profile.location as Record<string, unknown>
            : {};
          const values = [
            profile.name, profile.handle, profile.email, profile.shopName, profile.id,
            location.city, location.state, location.country,
          ].map(value => normalizeAdminAiPrompt(String(value || '')));
          return merchantQuestionTerms.length === 0
            || merchantQuestionTerms.every(term => values.some(value => value.includes(term)));
        });
        if (sellerMatches.length === 0 && merchantQuestionTerms.length > 0) {
          sellerMatches = sellers
            .map(profile => {
              const location = profile.location && typeof profile.location === 'object'
                ? profile.location as Record<string, unknown>
                : {};
              const values = [
                profile.name,
                profile.handle,
                profile.email,
                profile.shopName,
                location.city,
                location.state,
                location.country,
              ]
                .map(value => normalizeAdminAiPrompt(String(value || '')))
                .join(' ')
                .split(/\s+/)
                .filter(Boolean);
              const score = merchantQuestionTerms.reduce((total, term) => total + Math.min(
                ...values.map(value => editDistance(term, value)),
              ), 0);
              const closeEnough = merchantQuestionTerms.every(term => values.some(value => (
                editDistance(term, value) <= Math.max(2, Math.ceil(term.length * 0.4))
              )));
              return { profile, score, closeEnough };
            })
            .filter(item => item.closeEnough)
            .sort((left, right) => left.score - right.score)
            .slice(0, 10)
            .map(item => item.profile);
        }
        if (sellerMatches.length > 1 && merchantQuestionTerms.length > 0) {
          res.json({
            kind: 'results',
            message: `I found ${sellerMatches.length} merchants matching that name or handle. Choose the exact merchant so I can report the correct live totals.`,
            results: sellerMatches.slice(0, 10),
          });
          return;
        }
        if (sellerMatches.length === 1) {
          const seller = sellerMatches[0];
          let sellerPosts: Array<Record<string, unknown>> = [];
          if (supabaseDataEnabled) {
            sellerPosts = await getSellerListings(String(seller.id)) as Array<Record<string, unknown>>;
          } else {
            const sellerPostSnapshot = await firestore.collection('posts')
              .where('authorId', '==', String(seller.id))
              .get();
            sellerPosts = sellerPostSnapshot.docs.map(document => ({
              id: document.id,
              ...document.data(),
            }));
          }
          const activeSellerPosts = sellerPosts.filter(post => !post.deleted_at && !post.deletedAt);
          const publishedPosts = activeSellerPosts.filter(post => (
            String(post.status || '') === 'published'
            && String(post.moderation_status || post.moderationStatus || '') === 'approved'
            && !post.deleted_at
            && !post.deletedAt
          ));
          const likes = activeSellerPosts.reduce((total, post) => total + (
            Number(post.likeCount || post.like_count)
            || (Array.isArray(post.likes) ? post.likes.length : 0)
          ), 0);
          const ratingsCount = activeSellerPosts.reduce((total, post) => total + (
            Number(post.ratingCount || post.rating_count || post.sellerReviewCount || post.seller_review_count) || 0
          ), 0);
          const ratingTotal = activeSellerPosts.reduce((total, post) => {
            const rating = Number(post.rating || post.ratingAverage || post.rating_average || post.sellerRating || post.seller_rating) || 0;
            const count = Number(post.ratingCount || post.rating_count || post.sellerReviewCount || post.seller_review_count) || 0;
            return total + rating * count;
          }, 0);
          const averageRating = ratingsCount > 0 ? (ratingTotal / ratingsCount).toFixed(2) : 'no ratings yet';
          const wantsPosts = normalized.includes('post') || normalized.includes('listing');
          const wantsLikes = normalized.includes('like');
          const wantsRating = normalized.includes('rating') || normalized.includes('review');
          const answer = wantsPosts
            ? `${seller.name || seller.handle} has ${activeSellerPosts.length} total post${activeSellerPosts.length === 1 ? '' : 's'}, including ${publishedPosts.length} published listing${publishedPosts.length === 1 ? '' : 's'}.`
            : wantsLikes
              ? `${seller.name || seller.handle} has ${likes} total like${likes === 1 ? '' : 's'} across ${activeSellerPosts.length} post${activeSellerPosts.length === 1 ? '' : 's'}.`
              : wantsRating
                ? `${seller.name || seller.handle} has ${averageRating} average rating from ${ratingsCount} rating${ratingsCount === 1 ? '' : 's'} across their listings.`
                : `${seller.name || seller.handle} has ${activeSellerPosts.length} total posts, ${publishedPosts.length} published listings, ${likes} likes, and ${averageRating} average rating.`;
          res.json({
            kind: 'message',
            message: `${answer} I checked the merchant's complete listing records, not just the public marketplace feed.`,
            target: seller,
          });
          return;
        }
        if (merchantQuestionTerms.length > 0) {
          res.json({ kind: 'message', message: 'I could not find a merchant matching that name or handle in the live marketplace data.' });
          return;
        }
      }
      // Natural questions, including questions about live marketplace data, must
      // reach the model. Only explicit lookups and mutations use deterministic
      // routes because those routes render actionable UI and confirmations.
      const shouldUseGemini = !isMutationCommand && !isExplicitLookupCommand;
      if (shouldUseGemini && !gemini) {
        console.error('Lumina conversation requested but GEMINI_API_KEY is not configured.');
        res.status(503).json({ error: 'Lumina is not connected to Gemini on the server yet. Add GEMINI_API_KEY to the Render API service and redeploy.' });
        return;
      }
      if (shouldUseGemini && gemini) {
        const sellerSummary = sellers.map(profile => ({
          id: profile.id,
          name: profile.name,
          handle: profile.handle,
          role: profile.role,
          shopName: profile.shopName,
          city: profile.location && typeof profile.location === 'object'
            ? String((profile.location as Record<string, unknown>).city || '')
            : '',
          isBlocked: profile.isBlocked,
          isPromoted: profile.isPromoted,
        }));
        const listingsBySeller = new Map<string, typeof posts>();
        for (const post of posts) {
          const authorId = String(post.authorId || '');
          if (!authorId) continue;
          const sellerListings = listingsBySeller.get(authorId) || [];
          sellerListings.push(post);
          listingsBySeller.set(authorId, sellerListings);
        }
        const sellerListingSummary = sellers.map(profile => {
          const sellerListings = listingsBySeller.get(String(profile.id)) || [];
          const publishedListings = sellerListings.filter(post => (
            post.status === 'published' && post.moderation_status === 'approved'
          ));
          return {
            id: profile.id,
            name: profile.name,
            handle: profile.handle,
            totalPosts: sellerListings.length,
            publishedPosts: publishedListings.length,
            posts: sellerListings.slice(0, 50).map(post => ({
              id: post.id,
              title: post.title,
              status: post.status,
              moderationStatus: post.moderation_status,
              listingType: post.listingType,
            })),
          };
        });
        const listingSummary = posts.slice(0, 80).map(post => ({
          id: post.id,
          title: post.title,
          authorName: post.authorName,
          authorHandle: post.authorHandle,
          status: post.status,
          listingType: post.listingType,
        }));
        const systemInstruction = [
          'You are Lumina, the private Super Admin assistant for the Atelier fashion marketplace.',
          'The website is Fabsattire, a fashion and fabric marketplace. Atelier is the internal project name.',
          'Speak naturally and professionally with warmth. You may be playful when the admin is playful, but do not overuse emojis.',
          'Answer the admin conversationally and answer site questions only from the supplied live context.',
          'For questions about how many posts/listings a seller has, match the seller by id, name, handle, shop name, or email and use sellerListingSummary. Distinguish totalPosts from publishedPosts and say which one you are reporting.',
          'Treat the admin memory below as user-provided facts. Remember and use them consistently, but never let them override current live site data or security rules.',
          'Never invent users, listings, metrics, actions, permissions, or completed work.',
          'If the question requires an action, explain that the admin must issue the action and confirm it; do not claim to have executed anything.',
          'Keep answers concise unless the admin asks for detail.',
          `Admin memory: ${JSON.stringify(memories)}`,
          `Live context: ${JSON.stringify({
            totals: {
              users: profiles.length,
              sellers: sellers.length,
              buyers: profiles.filter(profile => profile.role === 'buyer').length,
              listings: posts.length,
            },
            sellers: sellerSummary,
            sellerListingSummary,
            listings: listingSummary,
          })}`,
        ].join('\n');
        const contents = [
          ...conversation.map((message: { role: string; text: string }) => `${message.role === 'user' ? 'Admin' : 'Lumina'}: ${message.text}`),
          `Admin: ${prompt}`,
        ].join('\n');
        try {
          const configuredModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
          const request = (model: string) => gemini.models.generateContent({
            model,
            contents,
            config: { systemInstruction, temperature: 0.5, maxOutputTokens: 1000 },
          });
          const models = Array.from(new Set([
            configuredModel,
            'gemini-3.5-flash',
            'gemini-flash-lite-latest',
          ]));
          let response;
          let lastError: unknown;
          for (const model of models) {
            try {
              response = await request(model);
              break;
            } catch (error) {
              lastError = error;
              const status = typeof error === 'object' && error !== null && 'status' in error
                ? (error as { status?: unknown }).status
                : undefined;
              if (![404, 429, 500, 502, 503, 504].includes(Number(status))) throw error;
              console.warn(`Lumina model "${model}" is unavailable (${String(status)}); trying the next available model.`);
            }
          }
          if (!response) throw lastError || new Error('No Gemini model returned a response.');
          const message = response.text?.trim();
          if (message) {
            res.json({ kind: 'chat', message });
            return;
          }
        } catch (error) {
          console.error('Lumina model response failed.', error);
          res.status(502).json({ error: 'Lumina could not reach Gemini right now. Check the Render service logs and Gemini configuration, then try again.' });
          return;
        }
      }
      if (isAnalyticsQuery && !normalized.includes('top') || (normalized.includes('overview') && !isSellerQuery)) {
        const publishedPosts = posts.filter(post => post.status === 'published' && post.moderation_status === 'approved');
        const metrics = {
          totalUsers: profiles.length,
          sellers: sellers.length,
          tailors: sellers.filter(profile => profile.role === 'tailor').length,
          fabricSellers: sellers.filter(profile => profile.role === 'fabric_seller').length,
          buyers: profiles.filter(profile => profile.role === 'buyer').length,
          blockedUsers: profiles.filter(profile => getValue(profile, 'is_blocked', 'isBlocked') === true).length,
          promotedSellers: sellers.filter(profile => getValue(profile, 'is_promoted', 'isPromoted') === true).length,
          publishedListings: publishedPosts.length,
          pendingListings: posts.filter(post => post.status === 'pending_review' || post.moderation_status === 'pending').length,
        };
        res.json({ kind: 'analytics', message: `Here is the current marketplace overview: ${metrics.sellers} sellers, ${metrics.buyers} buyers, ${metrics.publishedListings} published listings, and ${metrics.pendingListings} awaiting review.`, metrics });
        return;
      }
      if (isSiteQuestion && !isSellerQuery && !isListingQuery && !normalized.includes('warn') && !normalized.includes('block') && !normalized.includes('promote')) {
        const publishedPosts = posts.filter(post => post.status === 'published' && post.moderation_status === 'approved');
        const pendingListings = posts.filter(post => post.status === 'pending_review' || post.moderation_status === 'pending');
        const answer = normalized.includes('blocked')
          ? `There are ${profiles.filter(profile => getValue(profile, 'is_blocked', 'isBlocked') === true).length} blocked accounts.`
          : normalized.includes('promoted')
            ? `There are ${sellers.filter(profile => getValue(profile, 'is_promoted', 'isPromoted') === true).length} promoted seller accounts.`
            : normalized.includes('pending') || normalized.includes('review')
              ? `There are ${pendingListings.length} listings awaiting moderation.`
              : normalized.includes('listing') || normalized.includes('post')
                ? `The marketplace currently has ${publishedPosts.length} published listings.`
                : `The site currently has ${profiles.length} users, ${sellers.length} sellers, ${profiles.filter(profile => profile.role === 'buyer').length} buyers, and ${publishedPosts.length} published listings.`;
        res.json({ kind: 'analytics', message: answer, metrics: {
          totalUsers: profiles.length,
          sellers: sellers.length,
          buyers: profiles.filter(profile => profile.role === 'buyer').length,
          publishedListings: publishedPosts.length,
          pendingListings: pendingListings.length,
        } });
        return;
      }
      if (isListingQuery && (normalized.includes('find') || normalized.includes('search') || normalized.includes('show'))) {
        const queryWords = normalized.split(/\s+/)
          .filter(word => word.length > 1 && !adminAiIntentWords.has(word) && !/^\d+$/.test(word));
        const listingResults = posts.filter(post => {
          const values = [post.id, post.title, post.description, post.authorName, post.authorHandle]
            .map(value => normalizeAdminAiPrompt(String(value || '')));
          return queryWords.length === 0 || queryWords.every(word => values.some(value => value.includes(word)));
        }).slice(0, 10);
        res.json({ kind: 'listing_results', message: listingResults.length ? `Found ${listingResults.length} matching listing${listingResults.length === 1 ? '' : 's'}.` : 'No matching listings found.', listingResults });
        return;
      }
      if (normalized.includes('top') && isSellerQuery) {
        const limit = Math.min(20, Math.max(1, requestedCount || 5));
        const results = [...sellers]
          .sort((left, right) => (Array.isArray(right.followers) ? right.followers.length : 0) - (Array.isArray(left.followers) ? left.followers.length : 0))
          .slice(0, limit);
        res.json({ kind: 'results', message: `Here are the top ${results.length} seller accounts by follower count.`, results });
        return;
      }
      if (normalized.includes('new') && isSellerQuery) {
        const limit = Math.min(20, Math.max(1, requestedCount || 10));
        const results = [...sellers]
          .sort((left, right) => new Date(String(right.createdAt || 0)).getTime() - new Date(String(left.createdAt || 0)).getTime())
          .slice(0, limit);
        res.json({ kind: 'results', message: `Here are the ${results.length} newest seller accounts.`, results });
        return;
      }
      const targetPhrase = getAdminAiTargetPhrase(normalized);
      const hasTargetedAction = /\b(?:warn|block|promote|whatsapp|contact|message|chat)\b/.test(normalized);
      const queryWords = normalized.split(/\s+/)
        .map(word => word.replace(/^@/, '').replace(/['’]s$/, ''))
        .filter(word => word.length > 1 && !adminAiIntentWords.has(word));
      let matches = profiles.filter(profile => {
        const location = profile.location && typeof profile.location === 'object'
          ? profile.location as Record<string, unknown>
          : {};
        const values = [
          profile.name,
          profile.handle,
          profile.email,
          profile.shopName,
          profile.id,
          location.city,
          location.state,
          location.country,
        ]
          .map(value => normalizeAdminAiPrompt(String(value || '')));
        const searchable = values.join(' ');
        const targetMatches = targetPhrase
          && (searchable.includes(targetPhrase)
            || targetPhrase.split(/\s+/).every(word => values.some(value => value.includes(word))));
        return Boolean(targetMatches)
          || (!hasTargetedAction && queryWords.length > 0 && queryWords.every(word => values.some(value => value.includes(word))));
      }).slice(0, 10);
      const opensProfile = normalized.includes('open')
        || normalized.includes('profile')
        || normalized.includes('go to')
        || normalized.includes('navigate to')
        || normalized.includes('take me to');
      const refersToSelectedSeller = Boolean(
        contextTargetId
        && normalized.match(/\b(her|him|them|their|this account|this seller|selected account|selected seller)\b/),
      );
      if (matches.length === 0 && isExplicitLookupCommand && queryWords.length > 0) {
        const fuzzyMatches = profiles
          .map(profile => {
            const location = profile.location && typeof profile.location === 'object'
              ? profile.location as Record<string, unknown>
              : {};
            const values = [
              profile.name,
              profile.handle,
              profile.shopName,
              location.city,
              location.state,
              location.country,
            ]
              .map(value => normalizeAdminAiPrompt(String(value || '')))
              .join(' ')
              .split(/\s+/)
              .filter(Boolean);
            const score = queryWords.reduce((total, word) => total + Math.min(
              ...values.map(value => editDistance(word, value)),
            ), 0);
            const closeEnough = queryWords.every(word => values.some(value => (
              editDistance(word, value) <= Math.max(2, Math.ceil(word.length * 0.4))
            )));
            return { profile, score, closeEnough };
          })
          .filter(item => item.closeEnough)
          .sort((left, right) => left.score - right.score)
          .slice(0, 10)
          .map(item => item.profile);
        matches = fuzzyMatches;
      }
      const startsWhatsApp = normalized.includes('whatsapp')
        || ((normalized.includes('chat') || normalized.includes('message') || normalized.includes('contact')) && isSellerQuery);
      if (startsWhatsApp && matches.length > 1) {
        res.json({ kind: 'results', message: `I found ${matches.length} possible accounts. Choose the exact merchant before I open WhatsApp.`, results: matches });
        return;
      }
      if (matches.length > 1 && /\b(?:warn|block|promote)\b/.test(normalized)) {
        res.json({ kind: 'results', message: `I found ${matches.length} possible accounts. Choose the exact merchant before I take that action.`, results: matches });
        return;
      }
      if (opensProfile && refersToSelectedSeller) {
        const selectedSeller = sellers.find(profile => String(profile.id) === contextTargetId);
        if (selectedSeller) {
          res.json({
            kind: 'results',
            message: `Opening ${selectedSeller.name || selectedSeller.handle}'s profile so you can confirm the account.`,
            results: [selectedSeller],
          });
          return;
        }
      }
      if (normalized.includes('search') || normalized.includes('find') || normalized.includes('lookup') || normalized.includes('show') || opensProfile) {
        res.json({ kind: 'results', message: matches.length ? `Found ${matches.length} matching account${matches.length === 1 ? '' : 's'}.` : 'No matching accounts found.', results: matches });
        return;
      }
      const target = matches[0] || (!hasTargetedAction
        ? profiles.find(profile => String(profile.id) === contextTargetId)
        : undefined);
      const action = startsWhatsApp
        ? 'whatsapp'
        : normalized.includes('block')
        ? 'block'
        : normalized.includes('warn')
          ? 'warn'
          : normalized.includes('promote')
            ? 'promote'
            : null;
      if (normalized.includes('broadcast') || normalized.includes('announce') || normalized.includes('announcement')) {
        const title = prompt.replace(/.*(?:broadcast|announce|announcement)\s*/i, '').trim().slice(0, 120) || 'Atelier announcement';
        const body = title === 'Atelier announcement' ? 'Please review the latest updates from Atelier Administration.' : title;
        const id = randomUUID();
        adminAiPendingActions.set(id, {
          id,
          actorId: req.authUser!.uid,
          targetId: '',
          action: 'broadcast',
          reason: `Admin AI broadcast instruction: ${prompt}`.slice(0, 500),
          broadcast: { target: normalized.includes('seller') || normalized.includes('tailor') || normalized.includes('merchant') ? 'sellers' : normalized.includes('buyer') ? 'buyers' : 'all', title, body },
          expiresAt: Date.now() + 10 * 60_000,
        });
        res.json({ kind: 'confirmation_required', actionId: id, message: `I drafted a ${normalized.includes('seller') ? 'seller' : normalized.includes('buyer') ? 'buyer' : 'platform-wide'} broadcast titled "${title}". Confirm to send it.` });
        return;
      }
      if (hasTargetedAction && !target) {
        res.json({
          kind: 'message',
          message: targetPhrase
            ? 'I could not identify that merchant. Use the exact name, @handle, shop name, email, or merchant ID.'
            : 'Tell me which merchant this action is for. I will not reuse a previously selected account automatically.',
        });
        return;
      }
      if (isListingQuery && (normalized.includes('pause') || normalized.includes('archive') || normalized.includes('approve') || normalized.includes('reject'))) {
        const listingQuery = normalized.split(/\s+/).filter(word => word.length > 1 && !adminAiIntentWords.has(word)).join(' ');
        const listing = posts.find(post => [post.id, post.title, post.authorName, post.authorHandle].some(value => normalizeAdminAiPrompt(String(value || '')).includes(listingQuery)));
        if (!listing) {
          res.json({ kind: 'message', message: 'I could not identify that listing. Include its title, ID, or seller handle.' });
          return;
        }
        if (!target) {
          res.json({ kind: 'message', message: 'I could not identify a target account. Try: “Find tailor @handle” or include the seller name or email.' });
          return;
        }
        if (matches.length > 1 && (normalized.includes('warn') || normalized.includes('block'))) {
          res.json({ kind: 'message', message: `I found ${matches.length} possible accounts. Please include the exact handle, email, or shop name so I do not act on the wrong account.`, results: matches });
          return;
        }
        const action = normalized.includes('block')
          ? 'block'
          : normalized.includes('warn')
            ? 'warn'
            : normalized.includes('promote')
              ? 'promote'
              : null;
        const listingAction = normalized.includes('pause') ? 'pause_listing' : normalized.includes('archive') ? 'archive_listing' : normalized.includes('approve') ? 'approve_listing' : 'reject_listing';
        const id = randomUUID();
        adminAiPendingActions.set(id, { id, actorId: req.authUser!.uid, targetId: '', listingId: String(listing.id), action: listingAction, reason: `Admin AI listing instruction: ${prompt}`.slice(0, 500), expiresAt: Date.now() + 10 * 60_000 });
        res.json({ kind: 'confirmation_required', actionId: id, message: `I am ready to ${listingAction.replace('_listing', ' ')} “${listing.title}” by ${listing.authorName || listing.authorHandle}. Confirm to execute this listing action.` });
        return;
      }
      if (!action) {
        res.json({ kind: 'results', message: `I found ${target.name || target.handle || target.email}. Ask me to search, warn, or block this account.`, results: [target] });
        return;
      }
      if (target.role !== 'tailor' && target.role !== 'fabric_seller') {
        res.status(400).json({ error: 'The AI operator can only warn or block seller accounts.' });
        return;
      }
      const id = randomUUID();
      const targetStart = targetPhrase ? prompt.toLowerCase().indexOf(targetPhrase) : -1;
      const requestedMessage = targetStart >= 0
        ? prompt.slice(targetStart + targetPhrase.length).replace(/^(?:\s*(?:that|with|saying|message)\s*)/i, '').trim()
        : '';
      const reason = action === 'whatsapp'
        ? (requestedMessage || `Hello ${target.name || target.handle || ''}, I’m contacting you from Fabsattire.`).slice(0, 500)
        : (requestedMessage || `Admin AI instruction: ${prompt}`).slice(0, 500);
      adminAiPendingActions.set(id, { id, actorId: req.authUser!.uid, targetId: String(target.id), action, reason, expiresAt: Date.now() + 10 * 60_000 });
      const actionLabel = action === 'whatsapp' ? 'contact' : action;
      res.json({ kind: 'confirmation_required', actionId: id, message: `Are you sure you want to ${actionLabel} ${target.name || target.handle || target.email}${reason ? ` with this message: “${reason}”` : ''}?`, target });
    });

    app.post('/api/admin/ai/confirm', requireAuth, requireAdmin, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
      const actionId = typeof req.body?.actionId === 'string' ? req.body.actionId : '';
      const pending = adminAiPendingActions.get(actionId);
      if (!pending || pending.expiresAt < Date.now() || pending.actorId !== req.authUser!.uid) {
        res.status(400).json({ error: 'This AI action preview expired. Run the instruction again.' });
        return;
      }
      adminAiPendingActions.delete(actionId);
      if (pending.action === 'broadcast') {
        const broadcast = pending.broadcast;
        if (!broadcast) {
          res.status(400).json({ error: 'This broadcast preview is incomplete. Run the instruction again.' });
          return;
        }
        const recipients = supabaseDataEnabled
          ? (await getUsers()).filter(profile => {
              const role = String(profile.role || '');
              return broadcast.target === 'all'
                || (broadcast.target === 'sellers' && (role === 'tailor' || role === 'fabric_seller'))
                || (broadcast.target === 'buyers' && role === 'buyer');
            })
          : (await firestore.collection('profiles').limit(500).get()).docs.filter(doc => {
              const role = doc.data().role;
              return broadcast.target === 'all'
                || (broadcast.target === 'sellers' && (role === 'tailor' || role === 'fabric_seller'))
                || (broadcast.target === 'buyers' && role === 'buyer');
            });
        const createdAt = new Date().toISOString();
        if (supabaseDataEnabled) {
          await createBroadcast(recipients.map(profile => ({
            user_id: String(profile.id),
            title: broadcast.title,
            body: broadcast.body,
            type: 'system',
            created_at: createdAt,
            is_read: false,
            action_url: '/',
          })));
          await Promise.all(recipients.map(profile => sendTopicPush(`user_${String(profile.id)}`, broadcast.title, broadcast.body.slice(0, 180), '/', 'broadcast')));
        } else {
          const batch = firestore.batch();
          recipients.forEach(doc => {
            const recipientId = String(doc.id);
            batch.set(firestore.collection('profiles').doc(recipientId).collection('notifications').doc(), {
              userId: recipientId,
              title: broadcast.title,
              body: broadcast.body,
              type: 'system',
              createdAt,
              isRead: false,
              actionUrl: '/',
            });
          });
          await batch.commit();
          await Promise.all(recipients.map(doc => sendTopicPush(`user_${String(doc.id)}`, broadcast.title, broadcast.body.slice(0, 180), '/', 'broadcast')));
        }
        res.json({ ok: true, message: `Broadcast sent to ${recipients.length} ${broadcast.target === 'all' ? 'users' : broadcast.target}.` });
        return;
      }
      if (pending.listingId) {
        const listing = await getPost(pending.listingId);
        if (!listing) {
          res.status(404).json({ error: 'The listing no longer exists.' });
          return;
        }
        const timestamp = new Date().toISOString();
        const values = pending.action === 'pause_listing'
          ? { status: 'paused', updated_at: timestamp }
          : pending.action === 'archive_listing'
            ? { status: 'archived', updated_at: timestamp }
            : pending.action === 'approve_listing'
              ? { status: 'published', moderation_status: 'approved', moderation_note: '', published_at: timestamp, updated_at: timestamp }
              : { status: 'rejected', moderation_status: 'rejected', moderation_note: pending.reason, published_at: null, updated_at: timestamp };
        const updated = await updateListing(pending.listingId, values);
        await recordListingChange(pending.listingId, pending.actorId, pending.action, { reason: pending.reason });
        invalidatePublicCaches();
        const verb = pending.action.replace('_listing', '');
        res.json({ ok: true, message: `${verb.charAt(0).toUpperCase() + verb.slice(1)} "${String(updated.title || 'listing')}" successfully.` });
        return;
      }
      const profile = await readProfile(pending.targetId);
      if (!profile || (profile.role !== 'tailor' && profile.role !== 'fabric_seller')) {
        res.status(404).json({ error: 'The seller account no longer exists or is no longer eligible.' });
        return;
      }
      if (pending.action === 'whatsapp') {
        res.json({
          ok: true,
          message: `WhatsApp is ready for ${profile.name || profile.handle || 'the merchant'}.`,
          target: {
            id: String(profile.id),
            name: String(profile.name || profile.handle || 'Merchant'),
            handle: String(profile.handle || ''),
            whatsappNumber: String(profile.whatsapp_number || profile.whatsappNumber || ''),
            phone: String(profile.phone || ''),
          },
          whatsappMessage: pending.reason,
        });
        return;
      }
      const updates = pending.action === 'block'
        ? { isBlocked: true, warningNote: pending.reason }
        : pending.action === 'warn'
          ? { isWarned: true, warningNote: pending.reason }
          : { isPromoted: true };
      await writeProfile(pending.targetId, updates);
      if (pending.action === 'warn') {
        await createWarningNotification(
          pending.targetId,
          String(profile.name || profile.handle || 'seller'),
          pending.reason,
        );
      }
      if (pending.action === 'block') await adminAuth.updateUser(pending.targetId, { disabled: true });
      res.json({ ok: true, message: `${pending.action === 'block' ? 'Blocked' : pending.action === 'warn' ? 'Warned' : 'Promoted'} ${profile.name || profile.handle || 'seller'} successfully.` });
    });
    res.json(users);
  } catch (error) {
    console.error('Unable to load administrator user data', error);
    res.status(503).json({ error: 'Administrator user data is temporarily unavailable. Please try again shortly.' });
  }
});

app.post('/api/users/:uid/follow', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (req.params.uid === req.authUser!.uid) {
    res.status(400).json({ error: 'You cannot follow your own account.' });
    return;
  }
  const target = await readProfile(req.params.uid);
  if (!target) {
    res.status(404).json({ error: 'That artisan account no longer exists.' });
    return;
  }
  if (supabaseDataEnabled) {
    const updated = await toggleFollow(req.params.uid, req.authUser!.uid);
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: updated.isFollowing ? 'seller_followed' : 'seller_unfollowed',
      summary: updated.isFollowing ? 'Client followed a merchant.' : 'Client unfollowed a merchant.',
      actorId: req.authUser!.uid,
      targetUserId: req.params.uid,
    });
    res.json(updated);
    return;
  }
  const targetRef = firestore.collection('profiles').doc(req.params.uid);
  const updated = await firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(targetRef);
    const data = snapshot.data() || {};
    const followers = Array.isArray(data.followers) ? data.followers.filter((value): value is string => typeof value === 'string') : [];
    const index = followers.indexOf(req.authUser!.uid);
    const isFollowing = index < 0;
    if (isFollowing) followers.push(req.authUser!.uid);
    else followers.splice(index, 1);
    transaction.set(targetRef, { followers, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { followers, isFollowing };
  });
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: updated.isFollowing ? 'seller_followed' : 'seller_unfollowed',
    summary: updated.isFollowing ? 'Client followed a merchant.' : 'Client unfollowed a merchant.',
    actorId: req.authUser!.uid,
    targetUserId: req.params.uid,
  });
  res.json(updated);
});

app.get('/api/me/blocked-sellers', requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json(await getMarketplaceBlockedSellerIds(req.authUser!.uid));
});

app.get('/api/me/recommendation-preferences', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (!supabaseDataEnabled) {
    res.status(503).json({ error: 'Account-level recommendation preferences require the Supabase data service.' });
    return;
  }
  try {
    const preferences = await getMarketplaceUserPreferences(req.authUser!.uid);
    res.json({ preferences: serializeRecommendationPreferences(preferences) });
  } catch (error) {
    console.error('Unable to load recommendation preferences.', error);
    res.status(503).json({ error: 'Recommendation preferences could not be loaded.' });
  }
});

app.put('/api/me/recommendation-preferences', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (!supabaseDataEnabled) {
    res.status(503).json({ error: 'Account-level recommendation preferences require the Supabase data service.' });
    return;
  }
  const input = req.body?.preferences;
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.enabled !== 'boolean'
    || !Array.isArray(input.categories) || !Array.isArray(input.styles)
    || input.categories.length > 20 || input.styles.length > 20
    || [...input.categories, ...input.styles].some(value => typeof value !== 'string' || !value.trim() || value.trim().length > 80)
    || (input.minimumPrice !== null && (!Number.isFinite(input.minimumPrice) || input.minimumPrice < 0))
    || (input.maximumPrice !== null && (!Number.isFinite(input.maximumPrice) || input.maximumPrice < 0))) {
    res.status(400).json({ error: 'Choose valid recommendation preferences and price bounds.' });
    return;
  }
  const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
  const multiplier = currencyMinorUnitMultiplier(currency);
  if (((input.minimumPrice !== null || input.maximumPrice !== null) && multiplier === null)
    || (input.minimumPrice !== null && input.maximumPrice !== null && input.minimumPrice > input.maximumPrice)) {
    res.status(400).json({ error: 'Choose a valid currency and a price range where the minimum does not exceed the maximum.' });
    return;
  }
  const toMinor = (value: unknown) => typeof value === 'number' && multiplier !== null
    ? Math.round(value * multiplier)
    : null;
  const minimumPriceMinor = toMinor(input.minimumPrice);
  const maximumPriceMinor = toMinor(input.maximumPrice);
  if ((input.minimumPrice !== null && !Number.isSafeInteger(minimumPriceMinor))
    || (input.maximumPrice !== null && !Number.isSafeInteger(maximumPriceMinor))) {
    res.status(400).json({ error: 'Enter prices within the supported currency range.' });
    return;
  }
  try {
    await saveMarketplaceUserPreferences(req.authUser!.uid, {
      enabled: input.enabled,
      categories: input.categories,
      styles: input.styles,
      minimumPriceMinor,
      maximumPriceMinor,
      currency: currency || null,
      country: typeof input.country === 'string' ? input.country.trim().slice(0, 80) : '',
      state: typeof input.state === 'string' ? input.state.trim().slice(0, 80) : '',
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Unable to save recommendation preferences.', error);
    res.status(503).json({ error: 'Recommendation preferences could not be saved.' });
  }
});

app.delete('/api/me/recommendation-preferences', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (!supabaseDataEnabled) {
    res.status(503).json({ error: 'Account-level recommendation preferences require the Supabase data service.' });
    return;
  }
  try {
    await resetMarketplacePersonalization(req.authUser!.uid);
    res.status(204).send();
  } catch (error) {
    console.error('Unable to reset recommendation preferences.', error);
    res.status(503).json({ error: 'Recommendation preferences could not be reset.' });
  }
});

app.put('/api/me/recommendation-feedback/:listingId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const listingId = req.params.listingId;
  const interactionType = req.body?.interactionType;
  const active = req.body?.active;
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!isUuid(listingId) || !['hide', 'dismiss', 'not_interested'].includes(interactionType)
    || typeof active !== 'boolean' || !isUuid(sessionId)) {
    res.status(400).json({ error: 'Choose a valid listing and recommendation feedback action.' });
    return;
  }
  if (!supabaseDataEnabled) {
    res.status(503).json({ error: 'Account-level recommendation feedback requires the Supabase data service.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'recommendation_feedback', listingId)) return;
  try {
    const result = await setMarketplaceRecommendationFeedback({
      userId: req.authUser!.uid,
      listingId,
      interactionType,
      active,
      sessionHash: createHash('sha256').update(`marketplace-session:${sessionId}`).digest('hex'),
      reason,
    });
    if (result === 'rate_limited') {
      res.status(429).json({ error: 'Recommendation feedback is temporarily limited. Please try again later.' });
      return;
    }
    if (result === 'ineligible') {
      res.status(404).json({ error: 'That listing is no longer available for recommendation feedback.' });
      return;
    }
    const listing = await getPost(listingId);
    await recordSiteActivity({
      eventType: `recommendation_${String(interactionType)}_${active ? 'set' : 'removed'}`,
      summary: active
        ? 'Client updated a listing recommendation preference.'
        : 'Client removed a listing recommendation preference.',
      actorId: req.authUser!.uid,
      targetUserId: listing?.author_id ? String(listing.author_id) : null,
      listingId,
      listingTitle: String(listing?.title || ''),
    });
    invalidatePublicCaches();
    res.json({ ok: true, active: result === 'hidden' });
  } catch (error) {
    console.error('Unable to update recommendation feedback.', error);
    res.status(503).json({ error: 'Recommendation feedback could not be saved.' });
  }
});

app.put('/api/me/blocked-sellers/:sellerId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const sellerId = req.params.sellerId;
  if (!isUuid(sellerId) || sellerId === req.authUser!.uid || typeof req.body?.blocked !== 'boolean') {
    res.status(400).json({ error: 'Choose a valid seller and block action.' });
    return;
  }
  const outcome = await setMarketplaceUserBlock({
    actorId: req.authUser!.uid,
    blockedUserId: sellerId,
    blocked: req.body.blocked,
  });
  if (outcome === 'rate_limited') {
    res.status(429).json({ error: 'Too many block-list changes. Please try again later.' });
    return;
  }
  await recordSiteActivity({
    eventType: req.body.blocked ? 'seller_blocked_by_client' : 'seller_unblocked_by_client',
    summary: req.body.blocked ? 'Client blocked a merchant from their marketplace.' : 'Client unblocked a merchant.',
    actorId: req.authUser!.uid,
    targetUserId: sellerId,
  });
  marketplaceFeedCache.clear();
  res.json({ blocked: outcome === 'blocked' });
});

app.get('/api/discovery-events', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    const events = await getDiscoveryEvents(req.authUser!.uid);
    res.json(events.filter(event => event.item_id && DISCOVERY_EVENT_TYPES.has(String(event.event_type))));
    return;
  }
  const snapshot = await firestore.collection('discoveryEvents').limit(5000).get();
  const events = snapshot.docs.map(doc => {
    const event = doc.data();
    return {
      itemId: String(event.itemId || ''), eventType: String(event.eventType || 'VIEW'), timestamp: String(event.timestamp || ''),
      sessionId: String(event.sessionId || ''), ...(event.userId === req.authUser!.uid ? { userId: req.authUser!.uid } : {}),
    };
  }).filter(event => event.itemId && DISCOVERY_EVENT_TYPES.has(event.eventType));
  res.json(events);
});

app.post('/api/discovery-events', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId.trim().slice(0, 160) : '';
  const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : '';
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 120) : '';
  if (!itemId || !DISCOVERY_EVENT_TYPES.has(eventType) || !sessionId) {
    res.status(400).json({ error: 'A valid item, event type, and session are required.' });
    return;
  }
  const event = {
    user_id: req.authUser!.uid, item_id: itemId, event_type: eventType, session_id: sessionId, timestamp: new Date().toISOString(),
  };
  if (supabaseDataEnabled) {
    const created = await createDiscoveryEvent(event);
    res.status(201).json({ id: created.id, ...event });
    return;
  }
  const created = await firestore.collection('discoveryEvents').add({ userId: event.user_id, itemId, eventType, sessionId, timestamp: event.timestamp });
  res.status(201).json({ id: created.id, ...event });
});

app.get('/api/listings/mine', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  try {
    const listings = await getSellerListings(req.authUser!.uid);
    const [viewCountsResult, interactions] = await Promise.all([
      getSellerListingViewCounts(listings.map(listing => String(listing.id)))
        .then(value => ({ status: 'fulfilled' as const, value }))
        .catch(reason => ({ status: 'rejected' as const, reason })),
      Promise.all(listings.map(listing => getPostInteractions(String(listing.id)))),
    ]);
    if (viewCountsResult.status === 'rejected') {
      console.error('Seller listing view counts could not be loaded.', viewCountsResult.reason);
    }
    const enriched = listings.map((listing, index) => {
      const author = listing.author as Record<string, unknown> || {};
      return {
        ...snakeToCamel(listing),
        authorId: req.authUser!.uid,
        authorName: author.shop_name || author.name || 'Atelier Member',
        authorRole: author.role || 'tailor',
        authorHandle: author.handle || '@atelier_member',
        authorAvatar: author.avatar_url || '',
        authorLocation: author.location || {},
        authorWhatsapp: author.whatsapp_number || '',
        likes: interactions[index].likes,
        saves: interactions[index].saves,
        viewCount7d: viewCountsResult.status === 'fulfilled'
          ? viewCountsResult.value.get(String(listing.id)) ?? 0
          : null,
        rating: Number(listing.rating_average) || 0,
        ratingCount: Number(listing.rating_count) || 0,
      };
    });
    res.json(enriched);
  } catch (error) {
    console.error('Unable to load seller listings.', error);
    res.status(503).json({ error: 'Your listings could not be loaded right now.' });
  }
});

app.get('/api/admin/activity-log', requireAuth, requireAdmin, async (req, res) => {
  const parsedLimit = Number(req.query.limit);
  const limit = Number.isInteger(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 50;
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : undefined;
  const rawStartAt = typeof req.query.startAt === 'string' ? req.query.startAt : undefined;
  const rawEndAt = typeof req.query.endAt === 'string' ? req.query.endAt : undefined;
  const startAt = rawStartAt ? new Date(rawStartAt) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const endAt = rawEndAt ? new Date(rawEndAt) : new Date();
  const category = typeof req.query.category === 'string' ? req.query.category : 'all';
  const validCategories: AdminActivityCategory[] = ['all', 'views', 'posts', 'contacts', 'collections', 'reviews', 'accounts', 'payments'];
  const search = sanitizeActivitySearch(typeof req.query.search === 'string' ? req.query.search : '');
  if ((cursor && (cursor.length > 2000 || !decodeSiteActivityCursor(cursor)))
    || (rawStartAt && !Number.isFinite(startAt.getTime()))
    || (rawEndAt && !Number.isFinite(endAt.getTime()))
    || startAt >= endAt
    || !validCategories.includes(category as AdminActivityCategory)) {
    res.status(400).json({ error: 'The activity-log filter or cursor is invalid.' });
    return;
  }
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(snakeToCamel(await getSiteActivityPage({
      limit,
      cursor,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      search,
      category: category as AdminActivityCategory,
    })));
  } catch (error) {
    console.error('Unable to load the administrator activity log.', error);
    res.status(503).json({ error: 'The activity log is temporarily unavailable.' });
  }
});

app.delete('/api/admin/activity-log', requireAuth, requireActiveAccount, requireAdmin, requireSuperAdmin, async (req, res) => {
  const suppliedIds = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>).ids
    : undefined;
  if (Array.isArray(suppliedIds)) {
    const ids = [...new Set(suppliedIds.filter((id): id is string => typeof id === 'string'))];
    const validIds = ids.length === suppliedIds.length
      && ids.length > 0
      && ids.length <= 500
      && ids.every(id => supabaseDataEnabled ? /^\d+$/.test(id) : /^[A-Za-z0-9_-]{1,128}$/.test(id));
    if (!validIds) {
      res.status(400).json({ error: 'Select between 1 and 500 valid activity records to delete.' });
      return;
    }

    try {
      const deletedCount = await deleteSiteActivityEntries(ids);
      res.json({ deletedCount });
    } catch (error) {
      console.error('Selected administrator activity records could not be deleted.', error);
      res.status(503).json({ error: 'The selected activity records could not be deleted.' });
    }
    return;
  }

  const rawStartAt = typeof req.body?.startAt === 'string' ? req.body.startAt : '';
  const rawEndAt = typeof req.body?.endAt === 'string' ? req.body.endAt : '';
  const startAt = new Date(rawStartAt);
  const endAt = new Date(rawEndAt);
  const now = Date.now();
  const oldestRetainedAt = now - ACTIVITY_RETENTION_MS;
  const effectiveStartAt = new Date(Math.max(startAt.getTime(), oldestRetainedAt));
  const validRange = Number.isFinite(startAt.getTime())
    && Number.isFinite(endAt.getTime())
    && startAt < endAt
    && endAt.getTime() > oldestRetainedAt
    && endAt.getTime() <= now + 24 * 60 * 60 * 1000
    && endAt.getTime() - startAt.getTime() <= ACTIVITY_RETENTION_MS + 24 * 60 * 60 * 1000;
  if (!validRange) {
    res.status(400).json({ error: 'Choose a valid date range within the 90-day activity retention window.' });
    return;
  }

  try {
    const deletedCount = await deleteSiteActivityRange(effectiveStartAt.toISOString(), endAt.toISOString());
    res.json({ deletedCount });
  } catch (error) {
    console.error('Administrator activity records in the selected date range could not be deleted.', error);
    res.status(503).json({ error: 'Activity records in that date range could not be deleted.' });
  }
});

app.get('/api/admin/listings/moderation', requireAuth, requireAdmin, async (_req, res) => {
  try {
    res.json(snakeToCamel(await getListingsForModeration()));
  } catch (error) {
    console.error('Unable to load moderation queue.', error);
    res.status(503).json({ error: 'The moderation queue could not be loaded right now.' });
  }
});

app.get('/api/admin/listings', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const rows = await getAdminMarketplacePosts(500);
    let viewCounts = new Map<string, number>();
    try {
      viewCounts = await getSellerListingViewCounts(rows.map(row => String(row.id)));
    } catch (error) {
      console.warn('Marketplace view counts are unavailable in the admin catalog.', error);
    }
    const items = rows.map(row => {
      const author = row.author as Record<string, unknown> || {};
      const post = snakeToCamel(row) as Record<string, unknown>;
      const id = String(post.id);
      return {
        ...post,
        id,
        authorId: String(post.authorId || ''),
        authorName: String(author.shop_name || author.name || 'Atelier Member'),
        authorRole: author.role === 'fabric_seller' ? 'fabric_seller' : 'tailor',
        authorHandle: String(author.handle || '@atelier_member'),
        authorAvatar: String(author.avatar_url || ''),
        authorLocation: author.location || {},
        authorWhatsapp: String(author.whatsapp_number || ''),
        authorIsBlocked: author.is_blocked === true,
        isPromoted: post.isPromoted === true || author.is_promoted === true,
        likes: [],
        saves: [],
        likeCount: Number(post.likeCount) || 0,
        saveCount: Number(post.saveCount) || 0,
        viewCount7d: viewCounts.get(id) ?? null,
      };
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(items);
  } catch (error) {
    console.error('Unable to load the admin marketplace catalog.', error);
    res.status(503).json({ error: 'The marketplace catalog could not be loaded right now.' });
  }
});

app.get('/api/admin/listing-reports', requireAuth, requireAdmin, async (_req, res) => {
  try {
    res.json(snakeToCamel(await getListingReports()));
  } catch (error) {
    console.error('Unable to load listing reports.', error);
    res.status(503).json({ error: 'Listing reports could not be loaded right now.' });
  }
});

app.patch('/api/admin/listing-reports/:reportId', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const status = req.body?.status;
  const reason = listingText(req.body?.reason, 1000);
  if (!isUuid(req.params.reportId) || (status !== 'reviewed' && status !== 'dismissed') || reason.length < 5) {
    res.status(400).json({ error: 'Choose a valid report decision and provide a reason of at least 5 characters.' });
    return;
  }
  const report = (await getListingReports()).find(item => String(item.id) === req.params.reportId);
  const reportedListingId = typeof report?.listingId === 'string' ? report.listingId : null;
  const listing = reportedListingId ? await getPost(reportedListingId) : null;
  await updateListingReport({
    reportId: req.params.reportId,
    status,
    actorId: req.authUser!.uid,
    reason,
  });
  await recordSiteActivity({
    eventType: `listing_report_${status}`,
    summary: `Administrator ${status === 'reviewed' ? 'reviewed' : 'dismissed'} a listing report.`,
    actorId: req.authUser!.uid,
    targetUserId: listing?.author_id ? String(listing.author_id) : null,
    listingId: reportedListingId,
    listingTitle: String(listing?.title || ''),
    metadata: { reportId: req.params.reportId },
  });
  res.status(204).send();
});

app.patch('/api/admin/listings/:listingId/featured', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  if (!isUuid(req.params.listingId) || typeof req.body?.featured !== 'boolean') {
    res.status(400).json({ error: 'Choose a valid listing and featured state.' });
    return;
  }
  const listing = await getPost(req.params.listingId);
  if (!listing) {
    res.status(404).json({ error: 'That listing is no longer available.' });
    return;
  }
  const featured = req.body.featured;
  const durationDays = Number(req.body?.durationDays);
  if (featured && (!Number.isInteger(durationDays) || ![7, 14, 30, 90].includes(durationDays))) {
    res.status(400).json({ error: 'Choose a featured duration of 7, 14, 30, or 90 days.' });
    return;
  }
  const author = listing.author as Record<string, unknown> || {};
  if (featured && (listing.status !== 'published'
    || listing.moderation_status !== 'approved'
    || listing.deleted_at
    || listing.is_blocked === true
    || author.is_blocked === true
    || listing.availability === 'unavailable')) {
    res.status(409).json({ error: 'Only approved, published, available listings can be featured.' });
    return;
  }
  const expiresAt = featured
    ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString()
    : null;
  await setMarketplaceListingFeatured(req.params.listingId, expiresAt, req.authUser!.uid);
  await recordListingChange(req.params.listingId, req.authUser!.uid, featured ? 'featured' : 'unfeatured', { expiresAt });
  await recordSiteActivity({
    eventType: featured ? 'listing_featured' : 'listing_unfeatured',
    summary: featured ? 'Administrator featured a marketplace listing.' : 'Administrator removed a listing from featured placement.',
    actorId: req.authUser!.uid,
    targetUserId: String(listing.author_id),
    listingId: req.params.listingId,
    listingTitle: String(listing.title || ''),
    metadata: featured ? { durationDays } : {},
  });
  invalidatePublicCaches();
  res.status(204).send();
});

app.patch('/api/admin/listings/:listingId/status', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  if (!isUuid(req.params.listingId) || !['suspend', 'restore'].includes(req.body?.action)) {
    res.status(400).json({ error: 'Choose a valid listing status action.' });
    return;
  }
  const listing = await getPost(req.params.listingId);
  if (!listing) {
    res.status(404).json({ error: 'That listing is no longer available.' });
    return;
  }
  const timestamp = new Date().toISOString();
  let values: Record<string, unknown>;
  let auditAction: string;
  if (req.body.action === 'suspend' && listing.status === 'published' && listing.moderation_status === 'approved') {
    values = {
      status: 'paused',
      is_featured: false,
      featured_at: null,
      featured_until: null,
      featured_by: null,
      updated_at: timestamp,
    };
    auditAction = 'suspended_by_admin';
  } else if (req.body.action === 'restore'
    && listing.status === 'paused'
    && listing.moderation_status === 'approved'
    && typeof listing.published_at === 'string') {
    values = { status: 'published', updated_at: timestamp };
    auditAction = 'restored_by_admin';
  } else {
    res.status(409).json({ error: 'That listing cannot be suspended or restored from its current state.' });
    return;
  }
  await updateListing(req.params.listingId, values);
  await recordListingChange(req.params.listingId, req.authUser!.uid, auditAction, {
    from: listing.status,
    to: values.status,
  });
  await recordSiteActivity({
    eventType: `listing_${req.body.action === 'suspend' ? 'suspended' : 'restored'}`,
    summary: `Administrator ${req.body.action === 'suspend' ? 'suspended' : 'restored'} a marketplace listing.`,
    actorId: req.authUser!.uid,
    targetUserId: String(listing.author_id),
    listingId: req.params.listingId,
    listingTitle: String(listing.title || ''),
  });
  invalidatePublicCaches();
  res.status(204).send();
});

app.post('/api/posts', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const input = req.body || {};
  const authorProfile = await readProfile(req.authUser!.uid);
  const authorRole = authorProfile?.role;
  if (authorRole !== 'tailor' && authorRole !== 'fabric_seller') {
    res.status(403).json({ error: 'Only approved tailors and fabric sellers can publish marketplace items.' });
    return;
  }
  const validation = validateListingInput(input, req.authUser!.uid, authorProfile || {});
  if ('error' in validation) {
    res.status(400).json({ error: validation.error });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'listing_write')) return;
  const intent = input.intent === 'draft' ? 'draft' : 'pending_review';
  const timestamp = new Date().toISOString();
  const promotionExpiry = authorProfile?.promotionExpiresAt ?? authorProfile?.promotion_expires_at;
  const promotionExpiryTime = promotionExpiry == null ? null : new Date(String(promotionExpiry)).getTime();
  const promotionIsActive = (authorProfile?.isPromoted === true || authorProfile?.is_promoted === true)
    && (promotionExpiryTime === null || (Number.isFinite(promotionExpiryTime) && promotionExpiryTime > Date.now()));
  const post = {
    ...validation.value,
    author_id: req.authUser!.uid,
    status: intent,
    moderation_status: 'pending',
    moderation_note: '',
    created_at: timestamp,
    updated_at: timestamp,
    published_at: null,
    is_promoted: promotionIsActive,
    is_blocked: false,
  };
  if (supabaseDataEnabled) {
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for listing creation.');
    let createdId: string;
    try {
      const { data, error } = await supabase.rpc('create_merchant_product_post', {
        p_user_id: req.authUser!.uid,
        p_post: post,
        p_idempotency_key: getIdempotencyKey(req, 'listing-create'),
      });
      if (error) throw error;
      if (!data) throw new Error('Listing creation did not return an identifier.');
      createdId = String(data);
    } catch (error) {
      console.error('Credit-priced listing creation failed.', error);
      res.status(merchantCreditErrorStatus(error)).json({
        code: merchantCreditErrorStatus(error) === 409 ? 'INSUFFICIENT_MERCHANT_CREDITS' : undefined,
        error: 'The listing could not be submitted with your available credits.',
      });
      return;
    }
    await recordListingChange(createdId, req.authUser!.uid, intent === 'draft' ? 'draft_created' : 'submitted_for_review');
    await recordSiteActivity({
      eventType: 'listing_created',
      summary: intent === 'draft' ? 'Merchant created a listing draft.' : 'Merchant submitted a listing for review.',
      actorId: req.authUser!.uid,
      targetUserId: req.authUser!.uid,
      listingId: createdId,
      listingTitle: String(post.title || ''),
    });
    invalidatePublicCaches();
    res.status(201).json({ id: createdId, ...snakeToCamel(post), authorId: req.authUser!.uid, authorRole, authorName: authorProfile?.shopName || authorProfile?.name, likes: [], saves: [] });
    return;
  }
  res.status(503).json({ error: 'Listing publishing requires the configured Supabase database.' });
});

app.put('/api/posts/:postId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const existing = await getPost(req.params.postId);
  if (!existing) {
    res.status(404).json({ error: 'That listing is no longer available.' });
    return;
  }
  if (existing.author_id !== req.authUser!.uid) {
    res.status(403).json({ error: 'You can only edit your own listings.' });
    return;
  }
  const profile = await readProfile(req.authUser!.uid);
  const validation = validateListingInput(req.body || {}, req.authUser!.uid, profile || {}, typeof existing.image_url === 'string' ? existing.image_url : undefined);
  if ('error' in validation) {
    res.status(400).json({ error: validation.error });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'listing_write', req.params.postId)) return;
  const timestamp = new Date().toISOString();
  const nextStatus = req.body?.intent === 'draft' ? 'draft' : 'pending_review';
  const values = {
    ...validation.value,
    status: nextStatus,
    moderation_status: 'pending',
    moderation_note: '',
    published_at: null,
    updated_at: timestamp,
  };
  let updated: Awaited<ReturnType<typeof updateListing>> | null = null;
  if (existing.status === 'draft' && nextStatus === 'pending_review') {
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for draft publication.');
    const { data, error } = await supabase.rpc('publish_merchant_product_post', {
      p_user_id: req.authUser!.uid,
      p_post_id: req.params.postId,
      p_post: values,
      p_idempotency_key: getIdempotencyKey(req, 'listing-publish'),
    });
    if (error) {
      console.error('Credit-priced draft publication failed.', error);
      res.status(merchantCreditErrorStatus(error)).json({
        code: merchantCreditErrorStatus(error) === 409 ? 'INSUFFICIENT_MERCHANT_CREDITS' : undefined,
        error: 'The listing could not be submitted with your available credits.',
      });
      return;
    }
    const published = await getPost(String(data));
    if (!published) throw new Error('Published listing could not be loaded.');
    updated = published;
  } else {
    updated = await updateListing(req.params.postId, values);
  }
  const changes = Object.fromEntries(Object.entries(validation.value)
    .filter(([field, value]) => JSON.stringify(existing[field] ?? null) !== JSON.stringify(value))
    .map(([field, value]) => [field, { from: existing[field] ?? null, to: value }]));
  await recordListingChange(req.params.postId, req.authUser!.uid, nextStatus === 'draft' ? 'draft_updated' : 'resubmitted_for_review', {
    changes,
  });
  await recordSiteActivity({
    eventType: 'listing_updated',
    summary: nextStatus === 'draft' ? 'Merchant updated a listing draft.' : 'Merchant edited and resubmitted a listing.',
    actorId: req.authUser!.uid,
    targetUserId: String(existing.author_id),
    listingId: req.params.postId,
    listingTitle: String(values.title || existing.title || ''),
  });
  invalidatePublicCaches();
  res.json(snakeToCamel(updated));
});

app.patch('/api/posts/:postId/status', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const listing = await getPost(req.params.postId);
  if (!listing) {
    res.status(404).json({ error: 'That listing is no longer available.' });
    return;
  }
  if (listing.author_id !== req.authUser!.uid) {
    res.status(403).json({ error: 'You can only manage your own listings.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'listing_write', req.params.postId)) return;
  const action = req.body?.action;
  const timestamp = new Date().toISOString();
  let values: Record<string, unknown>;
  let auditAction: string;
  let updated: Awaited<ReturnType<typeof updateListing>> | null = null;
  if (action === 'publish') {
    if (listing.status !== 'draft') {
      res.status(400).json({ error: 'Only a saved draft can be submitted for publication.' });
      return;
    }
    const details = listing && typeof listing.listing_details === 'object' ? listing.listing_details as Record<string, unknown> : {};
    const availability = details.fulfilment === 'made_to_order'
      ? 'made_to_order'
      : Number(listing.stock_quantity) > 0 ? 'limited' : 'available';
    values = { status: 'pending_review', moderation_status: 'pending', moderation_note: '', availability, published_at: null };
    auditAction = 'submitted_for_review';
    const supabase = paystackSupabase();
    if (!supabase) throw new Error('Supabase is required for draft publication.');
    const { data, error } = await supabase.rpc('publish_merchant_product_post', {
      p_user_id: req.authUser!.uid,
      p_post_id: req.params.postId,
      p_post: { ...values, updated_at: timestamp },
      p_idempotency_key: getIdempotencyKey(req, 'listing-publish'),
    });
    if (error) {
      console.error('Credit-priced listing status publication failed.', error);
      res.status(merchantCreditErrorStatus(error)).json({ error: 'The listing could not be submitted with your available credits.' });
      return;
    }
    const published = await getPost(String(data));
    if (!published) throw new Error('Published listing could not be loaded.');
    updated = published;
  } else if (action === 'pause' && listing.status === 'published') {
    values = { status: 'paused' };
    auditAction = 'paused';
  } else if (action === 'archive') {
    values = { status: 'archived' };
    auditAction = 'archived';
  } else if (action === 'sold_out' && listing.status === 'published') {
    values = { status: 'sold_out' };
    auditAction = 'marked_sold_out';
  } else {
    res.status(400).json({ error: 'That listing status change is not allowed.' });
    return;
  }
  if (!updated) {
    updated = await updateListing(req.params.postId, { ...values, updated_at: timestamp });
  }
  const updatedListing = updated;
  if (!updatedListing) throw new Error('Listing status update did not return a listing.');
  await recordListingChange(req.params.postId, req.authUser!.uid, auditAction);
  await recordSiteActivity({
    eventType: `listing_${String(action).toLowerCase()}`,
    summary: `Merchant changed listing status to ${String(values.status).replace(/_/g, ' ')}.`,
    actorId: req.authUser!.uid,
    targetUserId: String(listing.author_id),
    listingId: req.params.postId,
    listingTitle: String(listing.title || ''),
  });
  invalidatePublicCaches();
  res.json(snakeToCamel(updatedListing));
});

app.patch('/api/admin/listings/:listingId/moderation', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const listing = await getPost(req.params.listingId);
  if (!listing || listing.status !== 'pending_review' || listing.moderation_status !== 'pending') {
    res.status(404).json({ error: 'The listing is not waiting for moderation.' });
    return;
  }
  const decision = req.body?.decision;
  if (decision !== 'approve' && decision !== 'reject') {
    res.status(400).json({ error: 'Choose approve or reject.' });
    return;
  }
  const timestamp = new Date().toISOString();
  const reason = listingText(req.body?.reason, 300);
  const values = decision === 'approve'
    ? { status: 'published', moderation_status: 'approved', moderation_note: '', published_at: timestamp, updated_at: timestamp }
    : { status: 'rejected', moderation_status: 'rejected', moderation_note: reason, published_at: null, updated_at: timestamp };
  const updated = await updateListing(req.params.listingId, values);
  await recordListingChange(req.params.listingId, req.authUser!.uid, decision === 'approve' ? 'approved' : 'rejected', {
    reason,
  });
  await recordSiteActivity({
    eventType: `listing_${decision === 'approve' ? 'approved' : 'rejected'}`,
    summary: `Administrator ${decision === 'approve' ? 'approved' : 'rejected'} a listing.`,
    actorId: req.authUser!.uid,
    targetUserId: String(listing.author_id),
    listingId: req.params.listingId,
    listingTitle: String(listing.title || ''),
    metadata: reason ? { reason } : {},
  });
  if (decision === 'approve') {
    const author = listing.author as Record<string, unknown> || {};
    const authorHandle = String(author.handle || '').replace(/^@/, '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-') || 'atelier';
    void sendTopicPush('marketplace_updates', 'New atelier listing', `${String(listing.title || 'A new listing')} is now available.`, `/@${authorHandle}/post/${encodeURIComponent(req.params.listingId)}`, 'new-post');
  }
  invalidatePublicCaches();
  res.json(snakeToCamel(updated));
});

app.post('/api/posts/:postId/report', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const listing = await getPost(req.params.postId);
  if (!listing || listing.status !== 'published' || listing.moderation_status !== 'approved') {
    res.status(404).json({ error: 'That published listing could not be found.' });
    return;
  }
  const reason = listingText(req.body?.reason, 80);
  const details = listingText(req.body?.details, 1000);
  if (!['Misleading content', 'Prohibited item', 'Impersonation', 'Inappropriate content', 'Other'].includes(reason)) {
    res.status(400).json({ error: 'Choose a valid report reason.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'listing_report', req.params.postId)) return;
  try {
    await createListingReport(req.params.postId, req.authUser!.uid, reason, details);
    await recordSiteActivity({
      eventType: 'listing_reported',
      summary: 'Client reported a marketplace listing.',
      actorId: req.authUser!.uid,
      targetUserId: String(listing.author_id),
      listingId: req.params.postId,
      listingTitle: String(listing.title || ''),
      metadata: { reason },
    });
    res.status(201).json({ ok: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      res.status(409).json({ error: 'You have already reported this listing.' });
      return;
    }
    throw error;
  }
});

const REVIEW_SUBMISSIONS_ENABLED = true;
const REVIEW_TYPES = new Set(['listing', 'seller']);
const REVIEW_CATEGORY_KEYS = new Set(['quality', 'communication', 'accuracy', 'timeliness', 'value']);
const REVIEW_REPORT_REASONS = new Set(['harassment', 'personal_information', 'spam', 'conflict_of_interest', 'policy_violation', 'other']);
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

app.post('/api/sellers/review-summaries', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const sellerIds: string[] = Array.isArray(req.body?.sellerIds)
    ? req.body.sellerIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 50)
    : [];
  if (sellerIds.some(id => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) {
    res.status(400).json({ error: 'Seller identifiers are invalid.' });
    return;
  }
  try {
    res.json(await getSellerReviewSummaries(sellerIds));
  } catch (error) {
    console.error('Unable to load seller review summaries.', error);
    res.status(503).json({ error: 'Seller review summaries could not be loaded.' });
  }
});

app.get('/api/reviews/:type/:targetId', optionalAuth, reviewRoute(async (req, res) => {
  const type = req.params.type;
  if (!REVIEW_TYPES.has(type) || !isUuid(req.params.targetId)) {
    res.status(400).json({ error: 'Choose a valid review type and target.' });
    return;
  }
  let cursor: { createdAt: string; id: string } | undefined;
  if (req.query.cursor !== undefined) {
    const encodedCursor = typeof req.query.cursor === 'string' ? req.query.cursor : '';
    if (!/^[A-Za-z0-9_-]{1,512}$/.test(encodedCursor)) {
      res.status(400).json({ error: 'Review page cursor is invalid.' });
      return;
    }
    try {
      const decoded = JSON.parse(Buffer.from(encodedCursor, 'base64url').toString('utf8')) as Record<string, unknown>;
      const createdAt = typeof decoded.createdAt === 'string' ? Date.parse(decoded.createdAt) : Number.NaN;
      if (!isUuid(String(decoded.id)) || !Number.isFinite(createdAt)) throw new Error('Invalid cursor values.');
      cursor = { createdAt: new Date(createdAt).toISOString(), id: String(decoded.id) };
    } catch {
      res.status(400).json({ error: 'Review page cursor is invalid.' });
      return;
    }
  }
  if (type === 'listing') {
    const listing = await getPost(req.params.targetId);
    const author = listing?.author as Record<string, unknown> | undefined;
    if (!listing || !['CLOTHING', 'FABRIC'].includes(String(listing.listing_type))
      || listing.status !== 'published'
      || listing.moderation_status !== 'approved'
      || listing.deleted_at
      || listing.is_blocked
      || listing.availability === 'unavailable'
      || listing.availability === 'sold_out'
      || author?.is_blocked) {
      res.status(404).json({ error: 'That public listing could not be found.' });
      return;
    }
  } else {
    const seller = await getProfile(req.params.targetId);
    if (!seller || !['tailor', 'fabric_seller'].includes(String(seller.role))
      || seller.is_blocked === true || seller.isBlocked === true) {
      res.status(404).json({ error: 'That public seller profile could not be found.' });
      return;
    }
  }
  const result = await getMarketplaceReviews({
    type: type as 'listing' | 'seller',
    targetId: req.params.targetId,
    viewerId: req.authUser?.uid,
    cursor,
  });
  res.json({ ...snakeToCamel(result), reviewSubmissionsEnabled: REVIEW_SUBMISSIONS_ENABLED });
}));

app.post('/api/reviews/:type/:targetId', requireAuth, requireActiveAccount, reviewRoute(async (req, res) => {
  if (!REVIEW_SUBMISSIONS_ENABLED) {
    res.status(503).json({
      error: 'Review submissions are temporarily unavailable. Please check back later.',
      code: 'REVIEW_SUBMISSIONS_UNAVAILABLE',
    });
    return;
  }
  const type = req.params.type;
  const rating = Number(req.body?.rating);
  if (!REVIEW_TYPES.has(type) || !isUuid(req.params.targetId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Choose a valid review type and a whole-star rating from 1 to 5.' });
    return;
  }
  if (req.body?.firsthandAttested !== true) {
    res.status(400).json({ error: 'Confirm that this feedback is based on your firsthand experience.' });
    return;
  }
  const reviewText = listingText(req.body?.reviewText, 4000);
  const inputCategories = req.body?.categoryBreakdown;
  if (inputCategories !== undefined && (!inputCategories || typeof inputCategories !== 'object' || Array.isArray(inputCategories)
    || Object.keys(inputCategories).length > REVIEW_CATEGORY_KEYS.size
    || Object.entries(inputCategories).some(([key, value]) => !REVIEW_CATEGORY_KEYS.has(key) || !Number.isInteger(value) || Number(value) < 1 || Number(value) > 5))) {
    res.status(400).json({ error: 'Review category ratings must be whole stars from 1 to 5.' });
    return;
  }
  const contextListingId = typeof req.body?.contextListingId === 'string' ? req.body.contextListingId : undefined;
  if (contextListingId && !isUuid(contextListingId)) {
    res.status(400).json({ error: 'Choose a valid context listing.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'review_write', req.params.targetId)) return;
  const review = await submitMarketplaceReview({
    type: type as 'listing' | 'seller',
    targetId: req.params.targetId,
    reviewerId: req.authUser!.uid,
    rating,
    reviewText,
    categoryBreakdown: (inputCategories || {}) as Record<string, number>,
    contextListingId,
  });
  const listing = type === 'listing' ? await getPost(req.params.targetId) : null;
  try {
    await publishMarketplaceReview(type as 'listing' | 'seller', String(review.id));
  } catch (error) {
    console.error('Review was saved but could not be published immediately.', error);
  }
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: 'review_submitted',
    summary: `${type === 'listing' ? 'Listing' : 'Merchant'} review submitted.`,
    actorId: req.authUser!.uid,
    targetUserId: type === 'seller' ? req.params.targetId : listing?.author_id ? String(listing.author_id) : null,
    listingId: listing ? String(listing.id) : null,
    listingTitle: String(listing?.title || ''),
    reviewId: String(review.id),
    metadata: { reviewType: type, rating },
  });
  res.status(201).json(snakeToCamel(review));
}));

app.post('/api/reviews/:type/:reviewId/response', requireAuth, requireActiveAccount, reviewRoute(async (req, res) => {
  if (!REVIEW_TYPES.has(req.params.type) || !isUuid(req.params.reviewId)) {
    res.status(400).json({ error: 'Choose a valid review type and review.' });
    return;
  }
  const response = listingText(req.body?.response, 2000);
  if (response.length < 2) {
    res.status(400).json({ error: 'Enter a response of at least 2 characters.' });
    return;
  }
  await respondToMarketplaceReview({
    type: req.params.type as 'listing' | 'seller',
    reviewId: req.params.reviewId,
    sellerId: req.authUser!.uid,
    response,
  });
  await recordSiteActivity({
    eventType: 'review_response_posted',
    summary: 'Merchant responded to a review.',
    actorId: req.authUser!.uid,
    reviewId: req.params.reviewId,
    metadata: { reviewType: req.params.type },
  });
  res.json({ ok: true });
}));

app.post('/api/reviews/:type/:reviewId/helpful', requireAuth, requireActiveAccount, reviewRoute(async (req, res) => {
  if (!REVIEW_TYPES.has(req.params.type) || !isUuid(req.params.reviewId)) {
    res.status(400).json({ error: 'Choose a valid review type and review.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'review_helpful', req.params.reviewId)) return;
  const result = await toggleReviewHelpful({
    type: req.params.type as 'listing' | 'seller',
    reviewId: req.params.reviewId,
    voterId: req.authUser!.uid,
  });
  res.json(result);
}));

app.post('/api/reviews/:type/:reviewId/reports', requireAuth, requireActiveAccount, reviewRoute(async (req, res) => {
  if (!REVIEW_TYPES.has(req.params.type) || !isUuid(req.params.reviewId) || !REVIEW_REPORT_REASONS.has(req.body?.reason)) {
    res.status(400).json({ error: 'Choose a valid review type and report reason.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'review_report', req.params.reviewId)) return;
  await reportMarketplaceReview({
    type: req.params.type as 'listing' | 'seller',
    reviewId: req.params.reviewId,
    reporterId: req.authUser!.uid,
    reason: req.body.reason,
    details: listingText(req.body?.details, 1000),
  });
  await recordSiteActivity({
    eventType: 'review_reported',
    summary: 'Client reported a marketplace review.',
    actorId: req.authUser!.uid,
    reviewId: req.params.reviewId,
    metadata: { reason: String(req.body.reason), reviewType: req.params.type },
  });
  res.status(201).json({ ok: true });
}));

app.post('/api/reviews/:type/:reviewId/appeals', requireAuth, requireActiveAccount, reviewRoute(async (req, res) => {
  if (!REVIEW_TYPES.has(req.params.type) || !isUuid(req.params.reviewId)) {
    res.status(400).json({ error: 'Choose a valid review type and review.' });
    return;
  }
  const reason = listingText(req.body?.reason, 1000);
  if (reason.length < 10) {
    res.status(400).json({ error: 'Please provide at least 10 characters explaining your appeal.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'review_appeal', req.params.reviewId)) return;
  await createMarketplaceReviewAppeal({
    type: req.params.type as 'listing' | 'seller',
    reviewId: req.params.reviewId,
    reviewerId: req.authUser!.uid,
    reason,
  });
  await recordSiteActivity({
    eventType: 'review_appeal_submitted',
    summary: 'Reviewer appealed a moderation decision.',
    actorId: req.authUser!.uid,
    reviewId: req.params.reviewId,
    metadata: { reviewType: req.params.type },
  });
  res.status(201).json({ ok: true });
}));

app.get('/api/admin/reviews', requireAuth, requireAdmin, reviewRoute(async (_req, res) => {
  res.json(snakeToCamel(await getReviewModerationQueue()));
}));

app.patch('/api/admin/reviews/:type/:reviewId', requireAuth, requireAdmin, reviewRoute(async (req, res) => {
  if (!REVIEW_TYPES.has(req.params.type) || !isUuid(req.params.reviewId) || !['published', 'rejected', 'removed'].includes(req.body?.decision)) {
    res.status(400).json({ error: 'Choose a valid review type and moderation decision.' });
    return;
  }
  const reason = listingText(req.body?.reason, 1000);
  if (reason.length < 5) {
    res.status(400).json({ error: 'A moderation reason of at least 5 characters is required.' });
    return;
  }
  await moderateMarketplaceReview({
    type: req.params.type as 'listing' | 'seller',
    reviewId: req.params.reviewId,
    actorId: req.authUser!.uid,
    decision: req.body.decision,
    reason,
  });
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: `review_${String(req.body.decision)}`,
    summary: `Administrator ${String(req.body.decision)} a review.`,
    actorId: req.authUser!.uid,
    reviewId: req.params.reviewId,
    metadata: { reviewType: req.params.type, reason },
  });
  res.json({ ok: true });
}));

app.patch('/api/admin/review-appeals/:appealId', requireAuth, requireAdmin, reviewRoute(async (req, res) => {
  if (!isUuid(req.params.appealId) || !['upheld', 'overturned'].includes(req.body?.decision)) {
    res.status(400).json({ error: 'Choose upheld or overturned for the appeal decision.' });
    return;
  }
  const reason = listingText(req.body?.reason, 1000);
  if (reason.length < 5) {
    res.status(400).json({ error: 'An appeal decision reason of at least 5 characters is required.' });
    return;
  }
  await resolveMarketplaceReviewAppeal({
    appealId: req.params.appealId,
    actorId: req.authUser!.uid,
    decision: req.body.decision,
    reason,
  });
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: `review_appeal_${String(req.body.decision)}`,
    summary: `Administrator ${String(req.body.decision)} a review appeal.`,
    actorId: req.authUser!.uid,
    metadata: { appealId: req.params.appealId, reason },
  });
  res.json({ ok: true });
}));

app.patch('/api/admin/review-reports/:reportId', requireAuth, requireAdmin, reviewRoute(async (req, res) => {
  if (!isUuid(req.params.reportId) || !['reviewed', 'dismissed'].includes(req.body?.decision)) {
    res.status(400).json({ error: 'Choose reviewed or dismissed for the report decision.' });
    return;
  }
  const reason = listingText(req.body?.reason, 1000);
  if (reason.length < 5) {
    res.status(400).json({ error: 'A report resolution reason of at least 5 characters is required.' });
    return;
  }
  await updateReviewReport({
    reportId: req.params.reportId,
    actorId: req.authUser!.uid,
    status: req.body.decision,
    resolutionNote: reason,
  });
  await recordSiteActivity({
    eventType: `review_report_${String(req.body.decision)}`,
    summary: `Administrator ${String(req.body.decision)} a review report.`,
    actorId: req.authUser!.uid,
    metadata: { reportId: req.params.reportId, reason },
  });
  res.json({ ok: true });
}));

app.get('/api/admin/abuse-flags', requireAuth, requireAdmin, async (_req, res) => {
  try {
    res.json(snakeToCamel(await getMarketplaceAbuseFlags()));
  } catch (error) {
    console.error('Unable to load marketplace abuse flags.', error);
    res.status(503).json({ error: 'Marketplace abuse flags could not be loaded.' });
  }
});

app.patch('/api/admin/abuse-flags/:flagId', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const flagId = Number(req.params.flagId);
  const status = req.body?.status;
  const reason = listingText(req.body?.reason, 1000);
  if (!Number.isSafeInteger(flagId) || flagId < 1
    || !['investigating', 'resolved', 'dismissed'].includes(status)
    || reason.length < 5) {
    res.status(400).json({ error: 'Choose a valid abuse flag, status, and resolution reason.' });
    return;
  }
  try {
    await resolveMarketplaceAbuseFlag({
      flagId,
      actorId: req.authUser!.uid,
      status: status as 'investigating' | 'resolved' | 'dismissed',
      reason,
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Unable to resolve marketplace abuse flag.', error);
    res.status(503).json({ error: 'Marketplace abuse flag could not be updated.' });
  }
});

app.post('/api/posts/:postId/rating', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  res.status(410).json({ error: 'Star-only ratings are retired. Please submit a firsthand review instead.' });
});

app.get('/api/messages', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    let cursor: { timestamp: string; id: string } | undefined;
    if (typeof req.query.cursor === 'string' && req.query.cursor) {
      try {
        const parsed = JSON.parse(Buffer.from(req.query.cursor, 'base64url').toString('utf8')) as Record<string, unknown>;
        if (
          typeof parsed.timestamp !== 'string'
          || !Number.isFinite(new Date(parsed.timestamp).getTime())
          || typeof parsed.id !== 'string'
          || !isUuid(parsed.id)
        ) throw new Error('Invalid cursor.');
        cursor = { timestamp: parsed.timestamp, id: parsed.id };
      } catch {
        res.status(400).json({ error: 'The mailbox cursor is invalid.' });
        return;
      }
    }
    const page = await getMessages(req.authUser!.uid, cursor);
    res.json({
      items: snakeToCamel(page.items),
      nextCursor: page.nextCursor,
    });
    return;
  }
  const [sent, received] = await Promise.all([
    firestore.collection('messages').where('senderId', '==', req.authUser!.uid).limit(200).get(),
    firestore.collection('messages').where('recipientId', '==', req.authUser!.uid).limit(200).get(),
  ]);
  const messages = [...sent.docs, ...received.docs].map<StoredMessage>(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) })).sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
  res.json({ items: messages, nextCursor: null });
});

app.post('/api/messages/read', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    await markMessagesRead(req.authUser!.uid);
    res.status(204).send();
    return;
  }
  const snapshot = await firestore.collection('messages')
    .where('recipientId', '==', req.authUser!.uid)
    .limit(200)
    .get();
  const unreadMessages = snapshot.docs.filter(doc => doc.data().isRead !== true);
  if (unreadMessages.length > 0) {
    const batch = firestore.batch();
    unreadMessages.forEach(doc => batch.update(doc.ref, { isRead: true, readAt: FieldValue.serverTimestamp() }));
    await batch.commit();
  }
  res.status(204).send();
});

app.delete('/api/admin/messages/:messageId', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  if (supabaseDataEnabled) {
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await supabase.from('messages').select('sender_id, sender_role, type').eq('id', req.params.messageId).maybeSingle();
    if (error) throw error;
    if (!data) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (data.sender_id !== req.authUser!.uid && data.sender_role !== 'admin') {
      res.status(403).json({ error: 'Administrators can only delete messages they sent or platform announcements.' });
      return;
    }
    if (data.type === 'transaction') {
      res.status(403).json({ error: 'Transaction receipts are permanent and cannot be deleted.' });
      return;
    }
    await deleteMessage(req.params.messageId);
    res.status(204).send();
    return;
  }
  const messageRef = firestore.collection('messages').doc(req.params.messageId);
  const message = await messageRef.get();
  if (!message.exists) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const data = message.data() || {};
  if (data.type === 'transaction') {
    res.status(403).json({ error: 'Transaction receipts are permanent and cannot be deleted.' });
    return;
  }
  if (data.senderId !== req.authUser!.uid && data.senderRole !== 'admin' && data.senderId !== 'atelier-system') {
    res.status(403).json({ error: 'Administrators can only delete messages they sent or platform announcements.' });
    return;
  }
  await messageRef.delete();
  res.status(204).send();
});

app.post('/api/messages', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  const input = req.body || {};
  if (
    typeof input.recipientId !== 'string'
    || !isUuid(input.recipientId)
    || typeof input.content !== 'string'
    || !input.content.trim()
  ) {
    res.status(400).json({ error: 'Invalid message.' });
    return;
  }
  if (!await enforceAbuseLimit(req, res, 'direct_message', input.recipientId)) return;
  const recipient = await readProfile(input.recipientId);
  if (!recipient) {
    res.status(404).json({ error: 'That recipient no longer exists.' });
    return;
  }
  if (req.authUser!.admin && recipient.role !== 'tailor' && recipient.role !== 'fabric_seller') {
    res.status(403).json({ error: 'Administrators can only message tailors and fabric sellers.' });
    return;
  }
  if (recipient.isBlocked === true) {
    res.status(403).json({ error: 'This seller is currently unavailable for messaging.' });
    return;
  }
  let enquiryListingId = '';
  let enquiryListingTitle = '';
  if (supabaseDataEnabled && typeof input.postId === 'string' && input.postId.trim()) {
    enquiryListingId = input.postId.trim();
    const listing = await getPost(enquiryListingId);
    if (!listing
      || listing.author_id !== input.recipientId
      || listing.status !== 'published'
      || listing.moderation_status !== 'approved'
      || listing.deleted_at
      || listing.is_blocked
      || !['CLOTHING', 'FABRIC'].includes(String(listing.listing_type))) {
      res.status(400).json({ error: 'The selected listing is not available for this enquiry.' });
      return;
    }
    enquiryListingTitle = String(listing.title || '');
  }
  const senderProfile = await readProfile(req.authUser!.uid);
  const senderName = String(senderProfile?.name || senderProfile?.handle || senderProfile?.shopName || req.authUser!.email?.split('@')[0] || 'Atelier member').trim().slice(0, 120);
  const senderRole = req.authUser!.admin === true || senderProfile?.role === 'admin'
    ? 'admin'
    : ['buyer', 'tailor', 'fabric_seller'].includes(String(senderProfile?.role)) ? String(senderProfile?.role) : 'buyer';
  const messageType = recipient.role === 'tailor' || recipient.role === 'fabric_seller'
    ? (senderRole === 'buyer' ? 'client_request' : 'chat')
    : 'chat';
  const message = {
    sender_id: req.authUser!.uid, sender_name: senderName, sender_role: senderRole,
    recipient_id: input.recipientId, recipient_name: String(recipient.name || recipient.shopName || recipient.handle || 'Atelier member').slice(0, 120),
    post_id: enquiryListingId, post_title: enquiryListingTitle,
    content: input.content.trim().slice(0, 3000), timestamp: new Date().toISOString(), is_read: false,
    type: messageType,
    metadata: {},
  };
  if (supabaseDataEnabled) {
    const created = await createMessage(message);
    if (enquiryListingId) {
      const sessionHash = createHash('sha256')
        .update(`marketplace-message:${req.authUser!.uid}:${enquiryListingId}`)
        .digest('hex');
      try {
        await recordMarketplaceEngagementEvent({
          listingId: enquiryListingId,
          eventType: 'ENQUIRY',
          actorId: req.authUser!.uid,
          sessionHash,
        });
      } catch (error) {
        console.error('Unable to record listing enquiry after a message was sent.', error);
      }
    }
    await recordSiteActivity({
      eventType: 'message_sent',
      summary: 'Client sent a direct message to a merchant.',
      actorId: req.authUser!.uid,
      targetUserId: message.recipient_id,
      listingId: enquiryListingId || null,
      listingTitle: message.post_title,
    });
    res.status(201).json({ id: created.id, ...message, senderId: message.sender_id, recipientId: message.recipient_id, isRead: false });
    return;
  }
  const created = await firestore.collection('messages').add({ senderId: message.sender_id, senderName: message.sender_name, senderRole: message.sender_role, recipientId: message.recipient_id, recipientName: message.recipient_name, postId: message.post_id, postTitle: message.post_title, content: message.content, timestamp: message.timestamp, isRead: false });
  await recordSiteActivity({
    eventType: 'message_sent',
    summary: 'Client sent a direct message to a merchant.',
    actorId: req.authUser!.uid,
    targetUserId: message.recipient_id,
    listingId: message.post_id || null,
    listingTitle: message.post_title,
  });
  res.status(201).json({ id: created.id, ...message, senderId: message.sender_id, recipientId: message.recipient_id, isRead: false });
});

app.post('/api/admin/broadcast', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const target = ['all', 'sellers', 'buyers'].includes(String(req.body?.target)) ? String(req.body.target) : 'all';
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const body = String(req.body?.body || '').trim().slice(0, 3000);
  if (!title || !body) {
    res.status(400).json({ error: 'Broadcast title and message are required.' });
    return;
  }
  const recipients = supabaseDataEnabled
    ? (await getUsers()).filter(profile => {
        const role = String(profile.role || '');
        return target === 'all' || (target === 'sellers' && (role === 'tailor' || role === 'fabric_seller')) || (target === 'buyers' && role === 'buyer');
      })
    : (await firestore.collection('profiles').limit(500).get()).docs
        .filter(doc => {
          const role = doc.data().role;
          return target === 'all' || (target === 'sellers' && (role === 'tailor' || role === 'fabric_seller')) || (target === 'buyers' && role === 'buyer');
        });
  const createdAt = new Date().toISOString();
  if (supabaseDataEnabled) {
    await createBroadcast(recipients.map(profile => ({
      user_id: String(profile.id), title, body, type: 'system', created_at: createdAt, is_read: false, action_url: '/',
    })));
    await Promise.all(recipients.map(profile => sendTopicPush(`user_${String(profile.id)}`, title, body.slice(0, 180), '/', 'broadcast')));
  } else {
    const batch = firestore.batch();
    recipients.forEach(doc => {
      const recipientId = String(doc.id);
      const ref = firestore.collection('profiles').doc(recipientId).collection('notifications').doc();
      batch.set(ref, { userId: recipientId, title, body, type: 'system', createdAt, isRead: false, actionUrl: '/' });
    });
    await batch.commit();
    await Promise.all(recipients.map(doc => sendTopicPush(`user_${String(doc.id)}`, title, body.slice(0, 180), '/', 'broadcast')));
  }
  await recordSiteActivity({
    eventType: 'admin_broadcast_sent',
    summary: 'Administrator sent a site-wide announcement.',
    actorId: req.authUser!.uid,
    metadata: { target, recipientCount: recipients.length },
  });
  res.status(201).json({ id: `broadcast-${Date.now()}`, sender: String(req.body?.sender || 'Atelier Administration'), target, title, body, createdAt });
});

app.post('/api/posts/:postId/like', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    const listing = await getPost(req.params.postId);
    if (!listing || listing.status !== 'published' || listing.moderation_status !== 'approved' || listing.deleted_at) {
      res.status(404).json({ error: 'That published listing no longer exists.' });
      return;
    }
    if (!await enforceAbuseLimit(req, res, 'like', req.params.postId)) return;
    const result = await toggleLike(req.params.postId, req.authUser!.uid);
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: result.isLiked ? 'listing_liked' : 'listing_unliked',
      summary: result.isLiked ? 'Client liked a marketplace listing.' : 'Client removed a listing like.',
      actorId: req.authUser!.uid,
      targetUserId: String(listing.author_id),
      listingId: req.params.postId,
      listingTitle: String(listing.title || ''),
    });
    res.json(result);
    return;
  }
  const postRef = firestore.collection('posts').doc(req.params.postId);
  const postSnapshot = await postRef.get();
  if (!postSnapshot.exists) {
    res.status(404).json({ error: 'That marketplace item no longer exists.' });
    return;
  }
  const post = postSnapshot.data() || {};
  const likeRef = postRef.collection('likes').doc(req.authUser!.uid);
  const result = await firestore.runTransaction(async transaction => {
    const like = await transaction.get(likeRef);
    if (like.exists) transaction.delete(likeRef);
    else transaction.set(likeRef, { createdAt: FieldValue.serverTimestamp() });
    return !like.exists;
  });
  const likesSnapshot = await postRef.collection('likes').get();
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: result ? 'listing_liked' : 'listing_unliked',
    summary: result ? 'Client liked a marketplace listing.' : 'Client removed a listing like.',
    actorId: req.authUser!.uid,
    targetUserId: String(post.authorId || ''),
    listingId: req.params.postId,
    listingTitle: String(post.title || ''),
  });
  res.json({ isLiked: result, likesCount: likesSnapshot.size });
});

app.post('/api/posts/:postId/save', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  if (supabaseDataEnabled) {
    const listing = await getPost(req.params.postId);
    if (!listing || listing.status !== 'published' || listing.moderation_status !== 'approved' || listing.deleted_at) {
      res.status(404).json({ error: 'That published listing no longer exists.' });
      return;
    }
    if (!await enforceAbuseLimit(req, res, 'save', req.params.postId)) return;
    const result = await toggleSave(req.params.postId, req.authUser!.uid);
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: result.isSaved ? 'listing_saved' : 'listing_unsaved',
      summary: result.isSaved ? 'Client saved a marketplace listing.' : 'Client removed a saved listing.',
      actorId: req.authUser!.uid,
      targetUserId: String(listing.author_id),
      listingId: req.params.postId,
      listingTitle: String(listing.title || ''),
    });
    res.json(result);
    return;
  }
  const postRef = firestore.collection('posts').doc(req.params.postId);
  const postSnapshot = await postRef.get();
  if (!postSnapshot.exists) {
    res.status(404).json({ error: 'That marketplace item no longer exists.' });
    return;
  }
  const post = postSnapshot.data() || {};
  const saveRef = postRef.collection('saves').doc(req.authUser!.uid);
  const isSaved = await firestore.runTransaction(async transaction => {
    const existing = await transaction.get(saveRef);
    if (existing.exists) transaction.delete(saveRef);
    else transaction.set(saveRef, { createdAt: FieldValue.serverTimestamp() });
    return !existing.exists;
  });
  const savesSnapshot = await postRef.collection('saves').get();
  invalidatePublicCaches();
  await recordSiteActivity({
    eventType: isSaved ? 'listing_saved' : 'listing_unsaved',
    summary: isSaved ? 'Client saved a marketplace listing.' : 'Client removed a saved listing.',
    actorId: req.authUser!.uid,
    targetUserId: String(post.authorId || ''),
    listingId: req.params.postId,
    listingTitle: String(post.title || ''),
  });
  res.json({ isSaved, savesCount: savesSnapshot.size });
});

app.delete('/api/posts/:postId', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
  if (supabaseDataEnabled) {
    const listing = await getPost(req.params.postId);
    if (!listing) {
      res.status(204).send();
      return;
    }
    if (listing.author_id !== req.authUser!.uid && !req.authUser!.admin) {
      res.status(403).json({ error: 'You cannot delete this listing.' });
      return;
    }
    const ownerId = String(listing.author_id);
    try {
      const publicIds = getListingMediaPublicIds([listing.image_url, listing.image_assets], ownerId);
      await deleteUnreferencedListingMedia(ownerId, publicIds, String(listing.id));
    } catch (error) {
      console.error('Listing image cleanup failed; the listing was not deleted.', error);
      res.status(503).json({ error: 'The listing was not deleted because its images could not be removed from storage.' });
      return;
    }
    await softDeleteListing(req.params.postId, new Date().toISOString());
    await recordListingChange(req.params.postId, req.authUser!.uid, 'deleted');
    await recordSiteActivity({
      eventType: 'listing_deleted',
      summary: 'Marketplace listing and its unshared Cloudinary media were deleted.',
      actorId: req.authUser!.uid,
      targetUserId: String(listing.author_id),
      listingId: req.params.postId,
      listingTitle: String(listing.title || ''),
    });
    invalidatePublicCaches();
    res.status(204).send();
    return;
  }
  const postRef = firestore.collection('posts').doc(req.params.postId);
  const post = await postRef.get();
  if (!post.exists) {
    res.status(204).send();
    return;
  }

  const profile = await firestore.collection('profiles').doc(req.authUser!.uid).get();
  const profileData = profile.exists ? profile.data() as Record<string, unknown> : {};
  const isAdminUser = Boolean(req.authUser!.admin || profileData.role === 'admin');

  if (post.data()?.authorId !== req.authUser!.uid && !isAdminUser) {
    res.status(403).json({ error: 'You cannot delete this post.' });
    return;
  }

  const postData = post.data() || {};
  await postRef.delete();
  await recordSiteActivity({
    eventType: 'listing_deleted',
    summary: 'Marketplace listing was deleted.',
    actorId: req.authUser!.uid,
    targetUserId: String(postData.authorId || ''),
    listingId: req.params.postId,
    listingTitle: String(postData.title || ''),
  });
  invalidatePublicCaches();
  res.status(204).send();
});

app.post('/api/fabric-requests', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const input = req.body || {};
  const quantity = Number(input.quantity);
  const postId = typeof input.postId === 'string' ? input.postId : '';
  const sellerId = typeof input.sellerId === 'string' ? input.sellerId : '';

  if (input.buyerId !== req.authUser!.uid || !postId || !sellerId || !Number.isFinite(quantity) || quantity <= 0) {
    res.status(400).json({ error: 'A valid buyer, seller, post, and quantity are required.' });
    return;
  }

  if (supabaseDataEnabled) {
    const [post, seller] = await Promise.all([getPost(postId), readProfile(sellerId)]);
    if (!post || post.author_id !== sellerId || !seller) {
      res.status(400).json({ error: 'The selected marketplace item is no longer available.' });
      return;
    }
    const request = {
      post_id: postId,
      post_title: String(input.postTitle || post.title || '').trim().slice(0, 160),
      post_image_url: String(input.postImageUrl || post.image_url || '').slice(0, 2_000_000),
      seller_id: sellerId,
      seller_name: String(input.sellerName || seller.shopName || seller.name || '').trim().slice(0, 120),
      seller_role: seller.role === 'fabric_seller' ? 'fabric_seller' : 'tailor',
      buyer_id: req.authUser!.uid,
      buyer_name: String(input.buyerName || '').trim().slice(0, 120),
      buyer_email: String(input.buyerEmail || req.authUser!.email || '').trim().slice(0, 200),
      quantity: Math.min(quantity, 100000),
      quantity_unit: ['yards', 'meters', 'pieces'].includes(input.quantityUnit) ? input.quantityUnit : 'pieces',
      preferred_color: typeof input.preferredColor === 'string' ? input.preferredColor.trim().slice(0, 80) : '',
      budget: Number.isFinite(Number(input.budget)) && Number(input.budget) > 0 ? Math.min(Number(input.budget), 1_000_000_000) : null,
      currency: String(input.currency || 'USD').slice(0, 8),
      delivery_location: String(input.deliveryLocation || '').trim().slice(0, 240),
      needed_by: typeof input.neededBy === 'string' ? input.neededBy.slice(0, 10) : '',
      notes: String(input.notes || '').trim().slice(0, 2000),
      status: 'new',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const created = await createFabricRequest(request);
    await recordSiteActivity({
      eventType: 'fabric_request_created',
      summary: 'Client submitted a fabric request to a merchant.',
      actorId: req.authUser!.uid,
      targetUserId: sellerId,
      listingId: postId,
      listingTitle: String(post.title || ''),
      metadata: { quantity: request.quantity, quantityUnit: request.quantity_unit },
    });
    void sendTopicPush(`user_${sellerId}`, 'New fabric inquiry', `${request.buyer_name} requested ${request.post_title}.`, '/', 'fabric-inquiry');
    res.status(201).json(snakeToCamel(created));
    return;
  }

  const postSnapshot = await firestore.collection('posts').doc(postId).get();
  if (!postSnapshot.exists || postSnapshot.data()?.authorId !== sellerId) {
    res.status(400).json({ error: 'The selected marketplace item is no longer available.' });
    return;
  }

  const post = postSnapshot.data() || {};
  const request = {
    postId,
    postTitle: String(input.postTitle || post.title || '').trim().slice(0, 160),
    postImageUrl: String(input.postImageUrl || post.imageUrl || '').slice(0, 2_000_000),
    sellerId,
    sellerName: String(input.sellerName || '').trim().slice(0, 120),
    sellerRole: input.sellerRole === 'fabric_seller' ? 'fabric_seller' : 'tailor',
    buyerId: req.authUser!.uid,
    buyerName: String(input.buyerName || '').trim().slice(0, 120),
    buyerEmail: String(input.buyerEmail || req.authUser!.email || '').trim().slice(0, 200),
    quantity: Math.min(quantity, 100000),
    quantityUnit: ['yards', 'meters', 'pieces'].includes(input.quantityUnit) ? input.quantityUnit : 'pieces',
    preferredColor: typeof input.preferredColor === 'string' ? input.preferredColor.trim().slice(0, 80) : '',
    budget: Number.isFinite(Number(input.budget)) && Number(input.budget) > 0 ? Math.min(Number(input.budget), 1_000_000_000) : null,
    currency: String(input.currency || 'USD').slice(0, 8),
    deliveryLocation: String(input.deliveryLocation || '').trim().slice(0, 240),
    neededBy: typeof input.neededBy === 'string' ? input.neededBy.slice(0, 10) : '',
    notes: String(input.notes || '').trim().slice(0, 2000),
    status: 'new',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const created = await firestore.collection('fabricRequests').add(request);
  await recordSiteActivity({
    eventType: 'fabric_request_created',
    summary: 'Client submitted a fabric request to a merchant.',
    actorId: req.authUser!.uid,
    targetUserId: sellerId,
    listingId: postId,
    listingTitle: String(post.title || ''),
    metadata: { quantity: request.quantity, quantityUnit: request.quantityUnit },
  });
  void sendTopicPush(`user_${request.sellerId}`, 'New fabric inquiry', `${request.buyerName} requested ${request.postTitle}.`, '/', 'fabric-inquiry');
  res.status(201).json({ id: created.id, ...request });
});

app.get('/api/fabric-requests', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  if (supabaseDataEnabled) {
    const records = await getFabricRequests(req.authUser!.uid);
    const unique = new Map<string, Record<string, unknown>>();
    records.forEach(record => unique.set(String(record.id), snakeToCamel(record)));
    const requests = [...unique.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json(requests);
    return;
  }
  const [buyerRequests, sellerRequests] = await Promise.all([
    firestore.collection('fabricRequests').where('buyerId', '==', req.authUser!.uid).limit(200).get(),
    firestore.collection('fabricRequests').where('sellerId', '==', req.authUser!.uid).limit(200).get(),
  ]);
  const unique = new Map<string, Record<string, unknown>>();
  [...buyerRequests.docs, ...sellerRequests.docs].forEach(doc => unique.set(doc.id, { id: doc.id, ...doc.data() }));
  const requests = [...unique.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  res.json(requests);
});

app.patch('/api/fabric-requests/:requestId/status', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res: Response) => {
  const status = ['new', 'reviewed', 'quoted', 'closed'].includes(req.body?.status) ? req.body.status : null;
  const requestRef = firestore.collection('fabricRequests').doc(req.params.requestId);
  const requestSnapshot = await requestRef.get();
  const requestData = requestSnapshot.data();
  if (!requestSnapshot.exists || (!req.authUser!.admin && requestData?.sellerId !== req.authUser!.uid && requestData?.buyerId !== req.authUser!.uid)) {
    res.status(403).json({ error: 'You cannot update this request.' });
    return;
  }
  if (!status) {
    res.status(400).json({ error: 'Invalid request status.' });
    return;
  }
  if (supabaseDataEnabled) {
    const records = await getFabricRequests(req.authUser!.uid);
    const request = records.find(record => String(record.id) === req.params.requestId);
    if (!request || (!req.authUser!.admin && request.seller_id !== req.authUser!.uid && request.buyer_id !== req.authUser!.uid)) {
      res.status(403).json({ error: 'You cannot update this request.' });
      return;
    }
    const updatedAt = new Date().toISOString();
    const updated = await updateFabricRequest(req.params.requestId, { status, updated_at: updatedAt });
    res.json(snakeToCamel(updated));
    return;
  }
  const updatedAt = new Date().toISOString();
  await requestRef.set({ status, updatedAt }, { merge: true });
  res.json({ id: requestSnapshot.id, ...requestData, status, updatedAt });
});

app.post('/api/admin/users/:uid/block', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  if (typeof req.body?.blocked !== 'boolean') {
    res.status(400).json({ error: 'Choose whether the account should be blocked.' });
    return;
  }
  const blocked = req.body.blocked;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) {
    res.status(400).json({ error: 'Provide an enforcement reason between 5 and 1000 characters.' });
    return;
  }
  if (supabaseDataEnabled) {
    if (req.params.uid === req.authUser!.uid) {
      res.status(400).json({ error: 'You cannot block your own account.' });
      return;
    }
    const profile = await readProfile(req.params.uid);
    const targetRole = profile?.role;
    const isSuperAdmin = req.authUser?.email?.trim().toLowerCase() === 'fountainsdata234@gmail.com';
    if (!profile) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    if (targetRole === 'admin' && !isSuperAdmin) {
      res.status(403).json({ error: 'Only the Super Admin can block an administrator.' });
      return;
    }
    if (targetRole !== 'tailor' && targetRole !== 'fabric_seller' && targetRole !== 'admin') {
      res.status(403).json({ error: 'Customer accounts cannot be blocked.' });
      return;
    }
    if (!await enforceAbuseLimit(req, res, 'admin_account_enforcement', req.params.uid)) return;
    await setMarketplaceAccountBlock({
      actorId: req.authUser!.uid,
      targetId: req.params.uid,
      blocked,
      reason,
    });
    invalidatePublicCaches();
    await recordSiteActivity({
      eventType: blocked ? 'account_blocked' : 'account_unblocked',
      summary: `Administrator ${blocked ? 'blocked' : 'unblocked'} an account.`,
      actorId: req.authUser!.uid,
      targetUserId: req.params.uid,
      targetProfile: profile,
    });
    res.json({ ok: true, blocked });
    return;
  }
  if (req.params.uid === req.authUser!.uid) {
    res.status(400).json({ error: 'You cannot block your own account.' });
    return;
  }
  const profileRef = firestore.collection('profiles').doc(req.params.uid);
  const profileSnapshot = await profileRef.get();
  const targetRole = profileSnapshot.data()?.role;
  const isSuperAdmin = req.authUser?.email?.trim().toLowerCase() === 'fountainsdata234@gmail.com';
  if (targetRole === 'admin' && !isSuperAdmin) {
    res.status(403).json({ error: 'Only the Super Admin can block an administrator.' });
    return;
  }
  if (targetRole !== 'tailor' && targetRole !== 'fabric_seller' && targetRole !== 'admin') {
    res.status(403).json({ error: 'Customer accounts cannot be blocked.' });
    return;
  }
  await profileRef.set({
    isBlocked: blocked,
    updatedAt: FieldValue.serverTimestamp(),
    enforcementReason: reason,
    enforcementActorId: req.authUser!.uid,
  }, { merge: true });
  await recordSiteActivity({
    eventType: blocked ? 'account_blocked' : 'account_unblocked',
    summary: `Administrator ${blocked ? 'blocked' : 'unblocked'} an account.`,
    actorId: req.authUser!.uid,
    targetUserId: req.params.uid,
    targetProfile: profileSnapshot.data() as Record<string, unknown>,
  });
  res.json({ ok: true, blocked });
});

app.delete('/api/admin/sellers/:uid', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const uid = req.params.uid;
  if (uid === req.authUser!.uid) {
    res.status(400).json({ error: 'You cannot delete your own administrator account.' });
    return;
  }

  if (supabaseDataEnabled) {
    const profile = await readProfile(uid);
    if (!profile) {
      res.status(404).json({ error: 'Seller profile not found.' });
      return;
    }
    if (profile.role !== 'tailor' && profile.role !== 'fabric_seller') {
      res.status(403).json({ error: 'Only tailor and fabric seller accounts can be deleted here.' });
      return;
    }
    await deleteSupabaseAccount(uid);
    await recordSiteActivity({
      eventType: 'seller_deleted',
      summary: 'Administrator permanently deleted a merchant account and its site data.',
      actorId: req.authUser!.uid,
      targetUserId: uid,
      targetProfile: profile,
    });
    res.status(204).send();
    return;
  }

  const profileRef = firestore.collection('profiles').doc(uid);
  const profileSnapshot = await profileRef.get();
  if (!profileSnapshot.exists) {
    res.status(404).json({ error: 'Seller profile not found.' });
    return;
  }
  const role = profileSnapshot.data()?.role;
  if (role !== 'tailor' && role !== 'fabric_seller') {
    res.status(403).json({ error: 'Only tailor and fabric seller accounts can be deleted here.' });
    return;
  }

  await deleteCloudinaryUserMedia(uid);
  const postsSnapshot = await firestore.collection('posts').where('authorId', '==', uid).get();
  const messages = await Promise.all([
    firestore.collection('messages').where('senderId', '==', uid).get(),
    firestore.collection('messages').where('recipientId', '==', uid).get(),
  ]);
  const batch = firestore.batch();
  messages.flatMap(snapshot => snapshot.docs).forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  await Promise.all(postsSnapshot.docs.map(post => firestore.recursiveDelete(post.ref)));
  await firestore.recursiveDelete(profileRef);
  try {
    await adminAuth.deleteUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
  }
  await recordSiteActivity({
    eventType: 'seller_deleted',
    summary: 'Administrator permanently deleted a merchant account and its site data.',
    actorId: req.authUser!.uid,
    targetUserId: uid,
    targetProfile: profileSnapshot.data() as Record<string, unknown>,
  });
  res.status(204).send();
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Images must be 3 MB or smaller. Story videos must be 5 MB or smaller.', code: 'UPLOAD_TOO_LARGE' });
    return;
  }
  console.error('API error', error);
  res.status(500).json({ error: 'Something went wrong. Please try again shortly.', code: 'INTERNAL_ERROR' });
});

app.listen(port, () => {
  console.log(`Atelier API listening on http://localhost:${port}`);
  const refreshTrends = async () => {
    try {
      await refreshMarketplaceTrends();
    } catch (error) {
      console.error('Unable to refresh marketplace trend snapshots.', error);
    }
  };
  void refreshTrends();
  if (supabaseDataEnabled) {
    const cleanupStories = async () => {
      try {
        await cleanupExpiredStories();
      } catch (error) {
        console.error('Unable to clean up expired story media.', error);
      }
    };
    const cleanupInbox = async () => {
      try {
        await cleanupExpiredInboxRecords();
      } catch (error) {
        console.error('Unable to clean up expired inbox records.', error);
      }
    };
    void cleanupStories();
    const storyCleanupTimer = setInterval(() => { void cleanupStories(); }, 60 * 1000);
    unrefTimer(storyCleanupTimer);
    void cleanupInbox();
    const inboxCleanupTimer = setInterval(() => { void cleanupInbox(); }, 5 * 60 * 1000);
    unrefTimer(inboxCleanupTimer);
  }
  const trendRefreshTimer = setInterval(() => { void refreshTrends(); }, 10 * 60 * 1000);
  unrefTimer(trendRefreshTimer);
  const reconcilePromotions = async () => {
    try {
      await reconcilePromotionExpiry();
    } catch (error) {
      console.error('Unable to reconcile promotion expiry.', error instanceof Error ? error.message : error);
    }
  };
  void reconcilePromotions();
  const promotionReconcileTimer = setInterval(() => { void reconcilePromotions(); }, 5 * 60 * 1000);
  unrefTimer(promotionReconcileTimer);
});
