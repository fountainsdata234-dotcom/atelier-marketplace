import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseMarketplaceSearch } from '../src/utils/marketplaceSearch.js';
import {
  deleteCloudinaryImage,
  deleteCloudinaryUserMedia,
  parseCloudinaryImagePublicId,
  uploadCloudinaryImage,
} from './cloudinaryMedia.js';
import { replaceSellerNameInTitle } from '../src/utils/profile.js';
import {
  getActivityCategoryEventTypes,
  matchesAdminActivityQuery,
  sanitizeActivitySearch,
  type AdminActivityCategory,
} from '../src/utils/adminActivityLog.js';

export type ProfileRecord = Record<string, unknown>;
export type PostRecord = Record<string, unknown>;
export type MessageRecord = Record<string, unknown>;
export type FabricRequestRecord = Record<string, unknown>;
export type NotificationRecord = Record<string, unknown>;
export type MarketplaceCursorValue = string | number | boolean | null;
export type MarketplaceCursor = { sort: string; values: MarketplaceCursorValue[] };
export type MarketplaceEngagementEventType = 'IMPRESSION' | 'VIEW' | 'SHARE' | 'ENQUIRY' | 'HIDE';
export type MarketplaceTrendCategory = 'TRENDING_NOW' | 'RISING' | 'POPULAR' | 'NEW_NOTICED' | 'HIGHLY_RATED' | 'MOST_VIEWED';
export type MarketplaceReviewType = 'listing' | 'seller';
export type ReviewModerationStatus = 'pending' | 'published' | 'rejected' | 'removed';
export type MarketplaceReviewCursor = { createdAt: string; id: string };

const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

export const supabaseDataEnabled = Boolean(supabaseUrl && supabaseServiceRoleKey);

const client = supabaseDataEnabled
  ? createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false } })
  : null;

function requireClient(): SupabaseClient {
  if (!client) throw new Error('Supabase database is not configured.');
  return client;
}

function normalizeError(error: unknown): Error & { code?: string; details?: string; hint?: string } {
  if (error instanceof Error) return error;
  if (!error || typeof error !== 'object') return new Error(String(error));
  const source = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
  const normalized = new Error(typeof source.message === 'string' ? source.message : String(error)) as Error & {
    code?: string;
    details?: string;
    hint?: string;
  };
  if (typeof source.code === 'string') normalized.code = source.code;
  if (typeof source.details === 'string') normalized.details = source.details;
  if (typeof source.hint === 'string') normalized.hint = source.hint;
  return normalized;
}

export function isMissingRpcFunction(error: unknown, functionName: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const details = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof details.code === 'string' ? details.code : '';
  const message = [details.message, details.details, details.hint]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase();
  return (code === 'PGRST202' || code === '42883') && message.includes(functionName.toLowerCase());
}

function toDatabaseRecord(values: ProfileRecord): ProfileRecord {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`), value]));
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export type StoryRecord = Record<string, unknown>;

export async function listActiveStories(): Promise<StoryRecord[]> {
  const { data, error } = await requireClient()
    .from('tailor_stories')
    .select('*, author:profiles!tailor_stories_tailor_id_fkey!inner(is_blocked,role,name,handle,shop_name)')
    .eq('author.is_blocked', false)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw normalizeError(error);
  return Array.isArray(data) ? data : [];
}

export async function createStory(values: StoryRecord): Promise<StoryRecord> {
  const record = { ...values };
  const optionalColumns: Record<string, string[]> = {
    thumbnail_url: ['thumbnailUrl'],
    caption: ['caption'],
    view_count: ['viewCount'],
    like_count: ['likeCount'],
  };

  for (let attempt = 0; attempt <= Object.keys(optionalColumns).length; attempt += 1) {
    const { data, error } = await requireClient().from('tailor_stories').insert(toDatabaseRecord(record)).select('*').single();
    if (!error) return data;

    const normalized = normalizeError(error);
    const missingColumn = String(normalized.message || '').match(/['"]([a-z_]+)['"]\s+column|column\s+['"]([a-z_]+)['"]/i);
    const columnName = missingColumn?.[1] || missingColumn?.[2];
    const fields = columnName ? optionalColumns[columnName] : undefined;
    if (!fields?.some(field => Object.prototype.hasOwnProperty.call(record, field))) throw normalized;
    fields.forEach(field => delete record[field]);
  }

  throw new Error('Story insert exceeded the legacy schema fallback limit.');
}

export async function deleteStory(storyId: string, tailorId: string): Promise<boolean> {
  const { data, error } = await requireClient()
    .from('tailor_stories')
    .delete()
    .eq('id', storyId)
    .eq('tailor_id', tailorId)
    .select('id')
    .maybeSingle();
  if (error) throw normalizeError(error);
  return Boolean(data);
}

export async function listExpiredStories(limit = 100): Promise<StoryRecord[]> {
  const { data, error } = await requireClient()
    .from('tailor_stories')
    .select('id,tailor_id,cloudinary_public_id,media_type,media_url')
    .lte('expires_at', new Date().toISOString())
    .limit(limit);
  if (error) throw normalizeError(error);
  return Array.isArray(data) ? data : [];
}

export async function deleteExpiredStoriesByIds(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await requireClient().from('tailor_stories').delete().in('id', ids);
  if (error) throw normalizeError(error);
}

export async function recordStoryView(storyId: string, userId: string): Promise<number> {
  const supabase = requireClient();
  const { data, error } = await supabase.rpc('record_tailor_story_view', {
    p_story_id: storyId,
    p_user_id: userId,
  });
  let viewCount: number;
  if (error && isMissingRpcFunction(error, 'record_tailor_story_view')) {
    const { data: activeStory, error: storyError } = await supabase
      .from('tailor_stories')
      .select('id')
      .eq('id', storyId)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (storyError) throw normalizeError(storyError);
    if (!activeStory) throw new Error('Active story does not exist.');
    const { error: viewError } = await supabase
      .from('tailor_story_views')
      .upsert({ story_id: storyId, user_id: userId }, { onConflict: 'story_id,user_id' });
    if (viewError) throw normalizeError(viewError);
    const { count, error: countError } = await supabase
      .from('tailor_story_views')
      .select('user_id', { count: 'exact', head: true })
      .eq('story_id', storyId);
    if (countError) throw normalizeError(countError);
    viewCount = count ?? 0;
  } else {
    if (error) throw normalizeError(error);
    viewCount = Number(data);
  }
  if (!Number.isInteger(viewCount) || viewCount < 0) {
    throw new Error('Story view returned an invalid count.');
  }
  return viewCount;
}

export async function toggleStoryLike(storyId: string, userId: string): Promise<{ isLiked: boolean; likeCount: number }> {
  const supabase = requireClient();
  const { data, error } = await supabase.rpc('toggle_tailor_story_like', {
    p_story_id: storyId,
    p_user_id: userId,
  });
  let result: { isLiked?: unknown; likeCount?: unknown } | null;
  if (error && isMissingRpcFunction(error, 'toggle_tailor_story_like')) {
    const { data: activeStory, error: storyError } = await supabase
      .from('tailor_stories')
      .select('id')
      .eq('id', storyId)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (storyError) throw normalizeError(storyError);
    if (!activeStory) throw new Error('Active story does not exist.');
    const { data: existing, error: existingError } = await supabase
      .from('tailor_story_likes')
      .select('story_id')
      .eq('story_id', storyId)
      .eq('user_id', userId)
      .maybeSingle();
    if (existingError) throw normalizeError(existingError);
    if (existing) {
      const { error: deleteError } = await supabase
        .from('tailor_story_likes')
        .delete()
        .eq('story_id', storyId)
        .eq('user_id', userId);
      if (deleteError) throw normalizeError(deleteError);
    } else {
      const { error: insertError } = await supabase
        .from('tailor_story_likes')
        .insert({ story_id: storyId, user_id: userId });
      if (insertError) throw normalizeError(insertError);
    }
    const { count, error: countError } = await supabase
      .from('tailor_story_likes')
      .select('user_id', { count: 'exact', head: true })
      .eq('story_id', storyId);
    if (countError) throw normalizeError(countError);
    result = { isLiked: !existing, likeCount: count ?? 0 };
  } else {
    if (error) throw normalizeError(error);
    result = data as { isLiked?: unknown; likeCount?: unknown } | null;
  }
  const likeCount = Number(result?.likeCount);
  if (!result || typeof result.isLiked !== 'boolean' || !Number.isInteger(likeCount) || likeCount < 0) {
    throw new Error('Story like returned an invalid response.');
  }
  return { isLiked: result.isLiked, likeCount };
}

export async function getStoryCounts(storyIds: string[], userId?: string): Promise<Map<string, { viewCount: number; likeCount: number; likedByViewer: boolean }>> {
  const supabase = requireClient();
  if (!storyIds.length) return new Map();
  const loadEngagementRows = async (table: 'tailor_story_views' | 'tailor_story_likes') => {
    const rows: { story_id: string; user_id: string }[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from(table)
        .select('story_id,user_id')
        .in('story_id', storyIds)
        .order('story_id')
        .order('user_id')
        .range(offset, offset + pageSize - 1);
      if (error) throw normalizeError(error);
      const page = Array.isArray(data) ? data : [];
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  };
  const [views, likes] = await Promise.all([
    loadEngagementRows('tailor_story_views'),
    loadEngagementRows('tailor_story_likes'),
  ]);
  const storyIdsLikedByViewer = new Set(
    userId ? likes.filter(row => row.user_id === userId).map(row => String(row.story_id)) : [],
  );
  const viewCounts = new Map<string, number>();
  const likeCounts = new Map<string, number>();
  views.forEach(row => {
    const storyId = String(row.story_id);
    viewCounts.set(storyId, (viewCounts.get(storyId) || 0) + 1);
  });
  likes.forEach(row => {
    const storyId = String(row.story_id);
    likeCounts.set(storyId, (likeCounts.get(storyId) || 0) + 1);
  });
  const result = new Map<string, { viewCount: number; likeCount: number; likedByViewer: boolean }>();
  storyIds.forEach(storyId => result.set(storyId, {
    viewCount: viewCounts.get(storyId) || 0,
    likeCount: likeCounts.get(storyId) || 0,
    likedByViewer: storyIdsLikedByViewer.has(storyId),
  }));
  return result;
}

export async function getProfile(uid: string): Promise<ProfileRecord | null> {
  const { data, error } = await requireClient().from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw normalizeError(error);
  return data;
}

export async function createAdminActivityLog(values: ProfileRecord): Promise<void> {
  const { error } = await requireClient().from('admin_activity_log').insert(values);
  if (error) throw normalizeError(error);
}

export async function getAdminActivityLogPage(options: {
  limit: number;
  cursor?: string;
  startAt: string;
  endAt: string;
  category: AdminActivityCategory;
  search: string;
}): Promise<{ items: ProfileRecord[]; nextCursor: string | null; hasMore: boolean }> {
  const search = sanitizeActivitySearch(options.search);
  const categoryEventTypes = getActivityCategoryEventTypes(options.category);
  let cursor: { occurredAt: string; id: string } | undefined;
  if (options.cursor) {
    try {
      const parsed = JSON.parse(Buffer.from(options.cursor, 'base64url').toString('utf8')) as Record<string, unknown>;
      if (typeof parsed.occurredAt !== 'string'
        || !Number.isFinite(Date.parse(parsed.occurredAt))
        || new Date(parsed.occurredAt).toISOString() !== parsed.occurredAt
        || typeof parsed.id !== 'string' || !/^\d+$/.test(parsed.id)) {
        throw new Error('Invalid activity cursor.');
      }
      cursor = { occurredAt: parsed.occurredAt, id: parsed.id };
    } catch {
      throw new Error('Activity log cursor is invalid.');
    }
  }

  const items: ProfileRecord[] = [];
  let scanned = 0;
  let scanCursor = cursor;
  let hasMore = false;
  let stopScanning = false;
  const pageSize = 200;
  const maximumScannedRows = 2_000;

  while (!stopScanning && scanned < maximumScannedRows && items.length <= options.limit) {
    const scanLimit = Math.min(pageSize, maximumScannedRows - scanned);
    let query = requireClient().from('admin_activity_log')
      .select('*')
      .gte('occurred_at', options.startAt)
      .lt('occurred_at', options.endAt)
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(scanLimit);
    if (categoryEventTypes) query = query.in('event_type', categoryEventTypes);
    if (scanCursor) {
      query = query.or(
        `occurred_at.lt.${scanCursor.occurredAt},and(occurred_at.eq.${scanCursor.occurredAt},id.lt.${scanCursor.id})`,
      );
    }
    const { data, error } = await query;
    if (error) throw normalizeError(error);
    const rows = data || [];
    if (rows.length === 0) {
      stopScanning = true;
      break;
    }

    scanned += rows.length;
    for (const row of rows) {
      scanCursor = { occurredAt: String(row.occurred_at), id: String(row.id) };
      if (matchesAdminActivityQuery(row, options.category, search)) items.push(row);
      if (items.length > options.limit) {
        hasMore = true;
        stopScanning = true;
        break;
      }
    }
    if (!stopScanning && rows.length < scanLimit) stopScanning = true;
  }

  if (!hasMore && !stopScanning && scanned >= maximumScannedRows && scanCursor) hasMore = true;
  const visibleItems = items.slice(0, options.limit);
  const lastVisible = visibleItems[visibleItems.length - 1];
  const nextCursor = hasMore
    ? Buffer.from(JSON.stringify({
        occurredAt: String(lastVisible?.occurred_at ?? scanCursor?.occurredAt ?? ''),
        id: String(lastVisible?.id ?? scanCursor?.id ?? ''),
      })).toString('base64url')
    : null;
  return { items: visibleItems, nextCursor, hasMore };
}

export async function deleteAdminActivityLogEntries(ids: string[]): Promise<number> {
  const numericIds = ids.map(Number);
  const { count, error } = await requireClient().from('admin_activity_log')
    .delete({ count: 'exact' })
    .in('id', numericIds);
  if (error) throw normalizeError(error);
  return count ?? 0;
}

export async function deleteAdminActivityLogRange(startAt: string, endAt: string): Promise<number> {
  const { count, error } = await requireClient().from('admin_activity_log')
    .delete({ count: 'exact' })
    .gte('occurred_at', startAt)
    .lt('occurred_at', endAt);
  if (error) throw normalizeError(error);
  return count ?? 0;
}

export async function pruneAdminActivityLog(): Promise<number> {
  const { data, error } = await requireClient().rpc('prune_admin_activity_log');
  if (error) throw normalizeError(error);
  const deletedCount = Number(data);
  if (!Number.isInteger(deletedCount) || deletedCount < 0) {
    throw new Error('Supabase returned an invalid audit-log cleanup count.');
  }
  return deletedCount;
}

export async function getProfileByEmail(email: string): Promise<ProfileRecord | null> {
  const { data, error } = await requireClient().from('profiles').select('*').eq('email', email.toLowerCase()).maybeSingle();
  if (error) throw normalizeError(error);
  return data;
}

export async function upsertProfile(uid: string, values: ProfileRecord): Promise<ProfileRecord> {
  const { data, error } = await requireClient().from('profiles').upsert({ id: uid, ...toDatabaseRecord(values) }, { onConflict: 'id' }).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function listProfiles(): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient().from('profiles').select('*').order('created_at', { ascending: false });
  if (error) throw normalizeError(error);
  return data || [];
}

export async function getUsers(includePrivate = false): Promise<ProfileRecord[]> {
  const query = includePrivate
    ? requireClient().from('profiles').select('*')
    : requireClient().from('profiles').select('id,name,role,shop_name,bio,handle,avatar_url,location,whatsapp_number,is_promoted,promotion_expires_at,promotion_targeting,is_blocked,followers,created_at');
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) throw normalizeError(error);
  return data || [];
}

export async function findNearbySellers(latitude: number, longitude: number, radiusKm: number): Promise<Array<{ sellerId: string; distanceKm: number }>> {
  const { data, error } = await requireClient().rpc('find_nearby_sellers', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_radius_km: radiusKm,
  });
  if (error) throw normalizeError(error);
  return (data || []).flatMap((row: { seller_id?: unknown; distance_km?: unknown }) => (
    typeof row.seller_id === 'string' && typeof row.distance_km === 'number' && Number.isFinite(row.distance_km)
      ? [{ sellerId: row.seller_id, distanceKm: row.distance_km }]
      : []
  ));
}

export async function toggleFollow(targetId: string, userId: string): Promise<{ followers: string[]; isFollowing: boolean }> {
  if (targetId === userId) throw new Error('You cannot follow your own account.');
  const { data, error } = await requireClient().from('profiles').select('followers').eq('id', targetId).single();
  if (error) throw normalizeError(error);
  const followers = Array.isArray(data.followers) ? data.followers.filter((id: unknown) => typeof id === 'string') : [];
  const isFollowing = !followers.includes(userId);
  const nextFollowers = isFollowing ? [...followers, userId] : followers.filter(id => id !== userId);
  const { data: updated, error: updateError } = await requireClient().from('profiles').update({ followers: nextFollowers, updated_at: new Date().toISOString() }).eq('id', targetId).select('followers').single();
  if (updateError) throw normalizeError(updateError);
  return { followers: updated.followers, isFollowing };
}

export async function getProfileFollowerIds(userId: string): Promise<string[]> {
  const { data, error } = await requireClient().from('profiles').select('followers').eq('id', userId).single();
  if (error) throw normalizeError(error);
  return Array.isArray(data.followers)
    ? [...new Set(data.followers.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0))]
    : [];
}

export async function updateProfile(uid: string, values: ProfileRecord): Promise<ProfileRecord> {
  const { data, error } = await requireClient().from('profiles').update(toDatabaseRecord(values)).eq('id', uid).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function getSellerCollections(userId: string): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient()
    .from('seller_collections')
    .select('*')
    .eq('seller_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw normalizeError(error);
  return data || [];
}

export async function getAllSellerCollections(limit = 200): Promise<ProfileRecord[]> {
  const maxRows = Math.min(50_000, Math.max(0, Math.floor(limit)));
  const pageSize = 1_000;
  const collections: ProfileRecord[] = [];

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const end = Math.min(offset + pageSize, maxRows) - 1;
    const { data, error } = await requireClient()
      .from('seller_collections')
      .select('*, seller:profiles!seller_collections_seller_id_fkey!inner(is_blocked,role,name,handle,shop_name)')
      .eq('seller.is_blocked', false)
      .order('created_at', { ascending: false })
      .range(offset, end);
    if (error) throw normalizeError(error);
    collections.push(...(data || []));
    if (!data || data.length < end - offset + 1) break;
  }

  return collections;
}

export async function removeUserFromFollowers(userId: string): Promise<void> {
  const supabase = requireClient();
  const affectedProfiles: Array<{ id: string; followers: string[] }> = [];
  const pageSize = 500;
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, followers')
      .contains('followers', [userId])
      .range(offset, offset + pageSize - 1);
    if (error) throw normalizeError(error);
    if (!data?.length) break;

    affectedProfiles.push(...data.map(profile => ({
      id: String(profile.id),
      followers: Array.isArray(profile.followers)
        ? profile.followers.filter((followerId: unknown): followerId is string => typeof followerId === 'string')
        : [],
    })));
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  for (let index = 0; index < affectedProfiles.length; index += 50) {
    const { error } = await Promise.all(affectedProfiles.slice(index, index + 50).map(profile =>
      supabase.from('profiles')
        .update({ followers: profile.followers.filter(followerId => followerId !== userId) })
        .eq('id', profile.id)
    )).then(results => ({ error: results.find(result => result.error)?.error }));
    if (error) throw normalizeError(error);
  }
}

export async function createSellerCollection(userId: string, values: ProfileRecord): Promise<ProfileRecord> {
  const { data, error } = await requireClient()
    .from('seller_collections')
    .insert({ ...toDatabaseRecord(values), seller_id: userId })
    .select('*')
    .single();
  if (error) throw normalizeError(error);
  return data;
}

export async function deleteSellerCollection(userId: string, collectionId: string): Promise<void> {
  const { error } = await requireClient().from('seller_collections').delete().eq('id', collectionId).eq('seller_id', userId);
  if (error) throw normalizeError(error);
}

export async function listMarketplaceStyleReferences(offset: number, limit: number): Promise<{
  items: ProfileRecord[];
  nextOffset: number | null;
}> {
  const { data, error } = await requireClient()
    .from('marketplace_style_references')
    .select('id,image_url,created_at')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit);
  if (error) throw normalizeError(error);
  const rows = data || [];
  const hasMore = rows.length > limit;
  return {
    items: rows.slice(0, limit),
    nextOffset: hasMore ? offset + limit : null,
  };
}

export async function getMarketplaceStyleReference(referenceId: string): Promise<ProfileRecord | null> {
  const { data, error } = await requireClient()
    .from('marketplace_style_references')
    .select('id,image_url')
    .eq('id', referenceId)
    .maybeSingle();
  if (error) throw normalizeError(error);
  return data || null;
}

export async function createMarketplaceStyleReferences(
  createdBy: string,
  references: Array<{ imageUrl: string; storagePath: string }>,
): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient()
    .from('marketplace_style_references')
    .insert(references.map(reference => ({
      image_url: reference.imageUrl,
      storage_path: reference.storagePath,
      created_by: createdBy,
    })))
    .select('id,image_url,created_at');
  if (error) throw normalizeError(error);
  return data || [];
}

export async function getMarketplaceStyleReferenceStoragePath(referenceId: string): Promise<string | null> {
  const { data, error } = await requireClient()
    .from('marketplace_style_references')
    .select('storage_path')
    .eq('id', referenceId)
    .maybeSingle();
  if (error) throw normalizeError(error);
  return typeof data?.storage_path === 'string' ? data.storage_path : null;
}

export async function deleteMarketplaceStyleReference(referenceId: string): Promise<string | null> {
  const { data, error } = await requireClient()
    .from('marketplace_style_references')
    .delete()
    .eq('id', referenceId)
    .select('storage_path')
    .maybeSingle();
  if (error) throw normalizeError(error);
  return typeof data?.storage_path === 'string' ? data.storage_path : null;
}

export async function updateAuthorPromotion(uid: string, isPromoted: boolean): Promise<void> {
  const { error } = await requireClient().from('posts').update({ is_promoted: isPromoted, updated_at: new Date().toISOString() }).eq('author_id', uid);
  if (error) throw normalizeError(error);
}

export async function getPosts(limit = 16, search?: string): Promise<PostRecord[]> {
  let query = requireClient().from('posts').select('*, author:profiles!posts_author_id_fkey(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked)')
    .eq('status', 'published')
    .eq('moderation_status', 'approved')
    .is('deleted_at', null)
    .eq('is_blocked', false)
    .neq('availability', 'unavailable')
    .neq('status', 'sold_out')
    .eq('author.is_blocked', false)
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (search) query = query.textSearch('search_document', search, { type: 'websearch', config: 'simple' });
  const { data, error } = await query;
  if (error) throw normalizeError(error);
  return (data || []).map(post => ({ ...post, author: post.author || {} }));
}

export async function getAdminMarketplacePosts(limit = 200): Promise<PostRecord[]> {
  const { data, error } = await requireClient()
    .from('posts')
    .select('*, author:profiles!posts_author_id_fkey(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked)')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw normalizeError(error);
  return (data || []).map(post => ({ ...post, author: post.author || {} }));
}

export async function getMarketplaceFeaturedPosts(limit = 48, viewerId?: string): Promise<PostRecord[]> {
  const blockedSellerIds = viewerId ? await getMarketplaceBlockedSellerIds(viewerId) : [];
  const hiddenListingIds = viewerId ? await getMarketplaceHiddenListingIds(viewerId) : [];
  let query = requireClient()
    .from('posts')
    .select('*, author:profiles!posts_author_id_fkey!inner(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked)')
    .eq('is_featured', true)
    .gt('featured_until', new Date().toISOString())
    .eq('status', 'published')
    .eq('moderation_status', 'approved')
    .is('deleted_at', null)
    .eq('is_blocked', false)
    .neq('availability', 'unavailable')
    .neq('status', 'sold_out')
    .eq('author.is_blocked', false)
    .not('published_at', 'is', null)
    .order('featured_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit);
  if (blockedSellerIds.length) query = query.not('author_id', 'in', `(${blockedSellerIds.join(',')})`);
  if (hiddenListingIds.length) query = query.not('id', 'in', `(${hiddenListingIds.join(',')})`);
  const { data, error } = await query;
  if (error) throw normalizeError(error);
  return (data || []).map(post => ({ ...post, author: post.author || {} }));
}

export async function setMarketplaceListingFeatured(
  listingId: string,
  featuredUntil: string | null,
  actorId: string,
): Promise<void> {
  const timestamp = new Date().toISOString();
  const values = featuredUntil
    ? { is_featured: true, featured_at: timestamp, featured_until: featuredUntil, featured_by: actorId, updated_at: timestamp }
    : { is_featured: false, featured_at: null, featured_until: null, featured_by: null, updated_at: timestamp };
  const { data, error } = await requireClient()
    .from('posts')
    .update(values)
    .eq('id', listingId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) throw normalizeError(error);
  if (!data) throw new Error('That listing is no longer available.');
}

const MARKETPLACE_SORT_FIELDS: Record<string, Array<{ field: string; direction: 'asc' | 'desc'; nullsLast?: boolean }>> = {
  relevance: [
    { field: 'popularity_score', direction: 'desc' },
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  newest: [
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  price_asc: [
    { field: 'price_min', direction: 'asc', nullsLast: true },
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  price_desc: [
    { field: 'price_min', direction: 'desc', nullsLast: true },
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  rating: [
    { field: 'rating_average', direction: 'desc' },
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  popularity: [
    { field: 'popularity_score', direction: 'desc' },
    { field: 'published_at', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
};

export function buildMarketplaceCursorFilter(sort: string, cursor: MarketplaceCursor): string {
  const fields = MARKETPLACE_SORT_FIELDS[sort];
  if (!fields || cursor.sort !== sort || cursor.values.length !== fields.length) {
    throw new Error('Invalid marketplace pagination cursor.');
  }

  const alternatives: string[] = [];
  for (let index = 0; index < fields.length; index += 1) {
    const terms: string[] = [];
    for (let previous = 0; previous < index; previous += 1) {
      const field = fields[previous];
      const value = cursor.values[previous];
      terms.push(value === null ? `${field.field}.is.null` : `${field.field}.eq.${String(value)}`);
    }

    const field = fields[index];
    const value = cursor.values[index];
    if (value === null) continue;
    const comparator = field.direction === 'asc' ? 'gt' : 'lt';
    const after = `${field.field}.${comparator}.${String(value)}`;
    terms.push(field.nullsLast ? `or(${after},${field.field}.is.null)` : after);
    alternatives.push(terms.length === 1 ? terms[0] : `and(${terms.join(',')})`);
  }

  if (!alternatives.length) throw new Error('Invalid marketplace pagination cursor.');
  return alternatives.join(',');
}

export async function getMarketplacePostsPage(options: {
  view: string;
  sort: string;
  search?: string;
  locationHint?: string;
  categoryId?: string;
  tag?: string;
  country?: string;
  state?: string;
  city?: string;
  minimumPrice?: number;
  maximumPrice?: number;
  currency?: string;
  material?: string;
  colour?: string;
  size?: string;
  fulfilment?: string;
  availability?: string;
  viewerId?: string;
  cursor?: MarketplaceCursor;
  limit: number;
}): Promise<{ rows: PostRecord[]; hasMore: boolean; nextSearchCursor?: MarketplaceCursor }> {
  const sortFields = MARKETPLACE_SORT_FIELDS[options.sort];
  if (!sortFields) throw new Error('Unsupported marketplace sort order.');
  const blockedSellerIds = options.viewerId
    ? await getMarketplaceBlockedSellerIds(options.viewerId)
    : [];
  const hiddenListingIds = options.viewerId
    ? await getMarketplaceHiddenListingIds(options.viewerId)
    : [];
  const blockedSellerFilter = blockedSellerIds.length
    ? `(${blockedSellerIds.join(',')})`
    : null;
  const hiddenListingFilter = hiddenListingIds.length
    ? `(${hiddenListingIds.join(',')})`
    : null;

  if (options.search && options.sort === 'relevance') {
    const parsedSearch = parseMarketplaceSearch(options.search);
    if (!parsedSearch.termGroups.length) return { rows: [], hasMore: false };
    const cursorScore = options.cursor?.values[0];
    const cursorId = options.cursor?.values[1];
    const { data: rankedIds, error: rankError } = await requireClient().rpc('search_marketplace_listing_ids', {
      p_term_groups: parsedSearch.termGroups,
      p_search_text: parsedSearch.text,
      p_location_hint: options.locationHint || parsedSearch.locationHint,
      p_view: options.view,
      p_category_id: options.categoryId || null,
      p_tag: options.tag || null,
      p_country: options.country || null,
      p_state: options.state || null,
      p_city: options.city || null,
      p_min_price: options.minimumPrice ?? null,
      p_max_price: options.maximumPrice ?? null,
      p_currency: options.currency || null,
      p_material: options.material || null,
      p_colour: options.colour || null,
      p_size: options.size || null,
      p_fulfilment: options.fulfilment || null,
      p_availability: options.availability || null,
      p_cursor_score: typeof cursorScore === 'number' ? cursorScore : null,
      p_cursor_id: typeof cursorId === 'string' ? cursorId : null,
      p_limit: options.limit + 1,
    });
    if (rankError) throw normalizeError(rankError);
    const ranked = (rankedIds || []) as Array<{ listing_id: string; search_score: number; location_match: boolean }>;
    const pageRanked = ranked.slice(0, options.limit);
    if (!pageRanked.length) return { rows: [], hasMore: false };
    let postsQuery = requireClient().from('posts')
      .select('*, author:profiles!posts_author_id_fkey!inner(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked)')
      .in('id', pageRanked.map(item => item.listing_id))
      .eq('status', 'published')
      .eq('moderation_status', 'approved')
      .is('deleted_at', null)
      .eq('is_blocked', false)
      .neq('availability', 'unavailable')
      .neq('status', 'sold_out')
      .eq('author.is_blocked', false)
      .not('published_at', 'is', null);
    if (blockedSellerFilter) postsQuery = postsQuery.not('author_id', 'in', blockedSellerFilter);
    if (hiddenListingFilter) postsQuery = postsQuery.not('id', 'in', hiddenListingFilter);
    const { data, error } = await postsQuery;
    if (error) throw normalizeError(error);
    const byId = new Map((data || []).map(post => [String(post.id), post]));
    const rows = pageRanked.flatMap(item => {
      const post = byId.get(item.listing_id);
      return post ? [{ ...post, author: post.author || {}, search_score: item.search_score, search_location_match: item.location_match }] : [];
    });
    const last = pageRanked[pageRanked.length - 1];
    return {
      rows,
      hasMore: ranked.length > options.limit,
      nextSearchCursor: ranked.length > options.limit
        ? { sort: 'relevance', values: [last.search_score, last.listing_id] }
        : undefined,
    };
  }

  let query = requireClient().from('posts')
    .select('*, author:profiles!posts_author_id_fkey!inner(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked)')
    .eq('status', 'published')
    .eq('moderation_status', 'approved')
    .is('deleted_at', null)
    .eq('is_blocked', false)
    .neq('availability', 'unavailable')
    .neq('status', 'sold_out')
    .eq('author.is_blocked', false)
    .not('published_at', 'is', null);
  if (blockedSellerFilter) query = query.not('author_id', 'in', blockedSellerFilter);
  if (hiddenListingFilter) query = query.not('id', 'in', hiddenListingFilter);

  if (options.view === 'clothing') query = query.eq('listing_type', 'CLOTHING');
  if (options.view === 'fabrics') query = query.eq('listing_type', 'FABRIC');
  if (options.view === 'tailors') query = query.eq('author.role', 'tailor').in('listing_type', ['CLOTHING', 'TAILOR_PORTFOLIO']);
  if (options.categoryId) query = query.ilike('category_id', escapeLikePattern(options.categoryId));
  if (options.tag) query = query.contains('tags', [options.tag]);
  if (options.search) {
    const parsedSearch = parseMarketplaceSearch(options.search);
    if (!parsedSearch.termGroups.length) return { rows: [], hasMore: false };
    query = query.textSearch('search_document', parsedSearch.text, { type: 'websearch', config: 'simple' });
  }
  if (options.country) query = query.ilike('author.location->>country', escapeLikePattern(options.country));
  if (options.state) query = query.eq('author.location->>state', options.state);
  if (options.city) query = query.eq('author.location->>city', options.city);
  if (options.minimumPrice !== undefined) {
    query = query.or(`price_max.gte.${options.minimumPrice},and(price_max.is.null,price_min.gte.${options.minimumPrice})`);
  }
  if (options.maximumPrice !== undefined) query = query.lte('price_min', options.maximumPrice);
  if (options.currency) query = query.eq('currency', options.currency);
  if (options.material) query = query.ilike('listing_details->>material', `%${escapeLikePattern(options.material)}%`);
  if (options.colour) query = query.ilike('listing_details->>colour', `%${escapeLikePattern(options.colour)}%`);
  if (options.size) query = query.contains('listing_details->sizes', [options.size]);
  if (options.fulfilment) query = query.eq('listing_details->>fulfilment', options.fulfilment);
  if (options.availability) query = query.eq('availability', options.availability);

  for (const field of sortFields) {
    query = query.order(field.field, {
      ascending: field.direction === 'asc',
      nullsFirst: field.nullsLast ? false : undefined,
    });
  }
  if (options.cursor) query = query.or(buildMarketplaceCursorFilter(options.sort, options.cursor));

  const { data, error } = await query.limit(options.limit + 1);
  if (error) throw normalizeError(error);
  const rows = data || [];
  return {
    rows: rows.slice(0, options.limit).map(post => ({ ...post, author: post.author || {} })),
    hasMore: rows.length > options.limit,
  };
}

export async function recordMarketplaceEngagementEvent(options: {
  listingId: string;
  eventType: MarketplaceEngagementEventType;
  actorId: string | null;
  sessionHash: string;
}): Promise<'recorded' | 'duplicate' | 'rate_limited' | 'ineligible'> {
  const { data, error } = await requireClient().rpc('record_marketplace_engagement_event', {
    p_listing_id: options.listingId,
    p_event_type: options.eventType,
    p_actor_id: options.actorId,
    p_session_hash: options.sessionHash,
  });
  if (error) throw normalizeError(error);
  if (data === 'recorded' || data === 'duplicate' || data === 'rate_limited' || data === 'ineligible') return data;
  throw new Error('Supabase returned an invalid marketplace event result.');
}

export async function consumeMarketplaceAbuseLimit(options: {
  action: string;
  actorId: string;
  targetId?: string;
  sessionHash?: string;
}): Promise<boolean> {
  const { data, error } = await requireClient().rpc('consume_marketplace_abuse_limit', {
    p_action: options.action,
    p_actor_id: options.actorId,
    p_session_hash: options.sessionHash || null,
    p_target_id: options.targetId || null,
  });
  if (error) throw normalizeError(error);
  if (typeof data !== 'boolean') throw new Error('Supabase returned an invalid abuse-limit result.');
  return data;
}

export async function getMarketplaceBlockedSellerIds(blockerId: string): Promise<string[]> {
  const { data, error } = await requireClient().rpc('get_marketplace_blocked_seller_ids', {
    p_blocker_id: blockerId,
  });
  if (error) throw normalizeError(error);
  if (!Array.isArray(data) || data.some(id => typeof id !== 'string')) {
    throw new Error('Supabase returned invalid blocked-seller data.');
  }
  return data;
}

export async function getMarketplaceHiddenListingIds(userId: string): Promise<string[]> {
  const { data, error } = await requireClient().from('user_interactions')
    .select('listing_id')
    .eq('user_id', userId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
  if (error) throw normalizeError(error);
  return (data || []).map(row => String(row.listing_id));
}

export async function getMarketplaceUserPreferences(userId: string): Promise<ProfileRecord | null> {
  const { data, error } = await requireClient().from('user_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw normalizeError(error);
  return data;
}

export async function saveMarketplaceUserPreferences(userId: string, preferences: ProfileRecord): Promise<void> {
  const { error } = await requireClient().rpc('save_marketplace_user_preferences', {
    p_user_id: userId,
    p_preferences: preferences,
  });
  if (error) throw normalizeError(error);
}

export async function resetMarketplacePersonalization(userId: string): Promise<void> {
  const { error } = await requireClient().rpc('reset_marketplace_personalization', {
    p_user_id: userId,
  });
  if (error) throw normalizeError(error);
}

export async function setMarketplaceRecommendationFeedback(options: {
  userId: string;
  listingId: string;
  interactionType: 'hide' | 'dismiss' | 'not_interested';
  active: boolean;
  sessionHash: string;
  reason?: string;
}): Promise<'hidden' | 'restored' | 'rate_limited' | 'ineligible'> {
  const { data, error } = await requireClient().rpc('set_marketplace_user_interaction', {
    p_user_id: options.userId,
    p_listing_id: options.listingId,
    p_interaction_type: options.interactionType,
    p_is_active: options.active,
    p_session_hash: options.sessionHash,
    p_reason: options.reason || '',
  });
  if (error) throw normalizeError(error);
  if (data === 'hidden' || data === 'restored' || data === 'rate_limited' || data === 'ineligible') return data;
  throw new Error('Supabase returned an invalid recommendation-feedback result.');
}

export async function recordMarketplaceRecommendationImpression(options: {
  listingId: string;
  userId: string | null;
  sessionHash: string;
  feedName: 'for_you' | 'trending' | 'category' | 'search';
  rankedPosition: number;
  reasonCode?: string;
}): Promise<'recorded' | 'duplicate' | 'rate_limited' | 'ineligible'> {
  const { data, error } = await requireClient().rpc('record_marketplace_recommendation_impression', {
    p_listing_id: options.listingId,
    p_user_id: options.userId,
    p_session_hash: options.sessionHash,
    p_feed_name: options.feedName,
    p_ranked_position: options.rankedPosition,
    p_reason_code: options.reasonCode || '',
    p_experiment_version: 'marketplace-v1',
  });
  if (error) throw normalizeError(error);
  if (data === 'recorded' || data === 'duplicate' || data === 'rate_limited' || data === 'ineligible') return data;
  throw new Error('Supabase returned an invalid recommendation-impression result.');
}

export async function setMarketplaceUserBlock(options: {
  actorId: string;
  blockedUserId: string;
  blocked: boolean;
}): Promise<'blocked' | 'unblocked' | 'rate_limited'> {
  const { data, error } = await requireClient().rpc('set_marketplace_user_block', {
    p_actor_id: options.actorId,
    p_blocked_user_id: options.blockedUserId,
    p_is_blocked: options.blocked,
  });
  if (error) throw normalizeError(error);
  if (data === 'blocked' || data === 'unblocked' || data === 'rate_limited') return data;
  throw new Error('Supabase returned an invalid block result.');
}

export async function setMarketplaceAccountBlock(options: {
  actorId: string;
  targetId: string;
  blocked: boolean;
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('set_marketplace_account_block', {
    p_actor_id: options.actorId,
    p_target_id: options.targetId,
    p_is_blocked: options.blocked,
    p_reason: options.reason,
  });
  if (error) throw normalizeError(error);
}

export async function getMarketplaceAbuseFlags(): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient().from('marketplace_abuse_flags')
    .select('*')
    .in('status', ['open', 'investigating'])
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw normalizeError(error);
  return data || [];
}

export async function resolveMarketplaceAbuseFlag(options: {
  flagId: number;
  actorId: string;
  status: 'investigating' | 'resolved' | 'dismissed';
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('resolve_marketplace_abuse_flag', {
    p_flag_id: options.flagId,
    p_actor_id: options.actorId,
    p_status: options.status,
    p_reason: options.reason,
  });
  if (error) throw normalizeError(error);
}

export async function recordMarketplaceSearchAuditEvent(options: {
  searchText: string;
  eventType: 'impression' | 'click' | 'save' | 'enquiry';
  sessionHash: string;
  listingId?: string;
  resultCount?: number;
}): Promise<void> {
  const { error } = await requireClient().rpc('record_marketplace_search_audit_event', {
    p_search_text: options.searchText,
    p_event_type: options.eventType,
    p_session_hash: options.sessionHash,
    p_listing_id: options.listingId || null,
    p_result_count: options.resultCount ?? null,
  });
  if (error) throw normalizeError(error);
}

export async function refreshMarketplaceTrends(): Promise<void> {
  const { error } = await requireClient().rpc('refresh_marketplace_trends');
  if (error) throw normalizeError(error);
}

export async function getMarketplaceTrendingPage(options: {
  category: MarketplaceTrendCategory;
  scopeType: 'global' | 'region' | 'category' | 'style';
  scopeValue: string;
  limit: number;
  viewerId?: string;
}): Promise<{ rows: PostRecord[]; fallback: boolean; fallbackMessage: string | null; computedAt: string | null }> {
  const supabase = requireClient();
  const blockedSellerIds = options.viewerId
    ? await getMarketplaceBlockedSellerIds(options.viewerId)
    : [];
  const hiddenListingIds = options.viewerId
    ? await getMarketplaceHiddenListingIds(options.viewerId)
    : [];
  const blockedSellerFilter = blockedSellerIds.length
    ? `(${blockedSellerIds.join(',')})`
    : null;

  const scoreFields: Record<MarketplaceTrendCategory, string> = {
    TRENDING_NOW: 'fast_trend_score',
    RISING: 'momentum_ratio',
    POPULAR: 'sustained_popularity',
    NEW_NOTICED: 'weighted_engagement_72h',
    HIGHLY_RATED: 'rating_average',
    MOST_VIEWED: 'qualified_views_7d',
  };
  let trendQuery = supabase.from('marketplace_trend_scores')
    .select('*, listing:posts!inner(*, author:profiles!posts_author_id_fkey!inner(id,name,shop_name,role,handle,avatar_url,location,whatsapp_number,is_promoted,is_blocked))')
    .eq('scope_type', options.scopeType)
    .eq('scope_value', options.scopeValue)
    .contains('category_labels', [options.category])
    .eq('listing.status', 'published')
    .eq('listing.moderation_status', 'approved')
    .is('listing.deleted_at', null)
    .eq('listing.is_blocked', false)
    .neq('listing.availability', 'unavailable')
    .neq('listing.status', 'sold_out')
    .eq('listing.author.is_blocked', false)
    .order(scoreFields[options.category], { ascending: false })
    .order('listing_id', { ascending: true })
    .limit(options.limit);
  if (blockedSellerFilter) trendQuery = trendQuery.not('listing.author_id', 'in', blockedSellerFilter);
  if (hiddenListingIds.length) trendQuery = trendQuery.not('listing_id', 'in', `(${hiddenListingIds.join(',')})`);

  const { data, error } = await trendQuery;
  if (error) throw normalizeError(error);

  if (data?.length) {
    return {
      rows: data.map(row => {
        const listing = row.listing as Record<string, unknown>;
        return {
          ...listing,
          author: listing.author || {},
          trendCategory: options.category,
          trendScore: Number(row[scoreFields[options.category]]) || 0,
          trendMomentum: Number(row.momentum_ratio) || 0,
          trendEngagementRate: Number(row.engagement_rate) || 0,
          trendConfidence: Number(row.confidence) || 0,
          trendComputedAt: row.computed_at,
          trendComponents: row.components || {},
        };
      }),
      fallback: false,
      fallbackMessage: null,
      computedAt: String(data[0].computed_at || ''),
    };
  }

  return {
    rows: [],
    fallback: true,
    fallbackMessage: 'No listings currently meet the qualified engagement thresholds for this trend category.',
    computedAt: null,
  };
}

export async function getMarketplaceViewerInteractions(postIds: string[], userId?: string): Promise<{
  likes: Set<string>;
  saves: Set<string>;
}> {
  if (!userId || !postIds.length) return { likes: new Set(), saves: new Set() };
  const supabase = requireClient();
  const [likes, saves] = await Promise.all([
    supabase.from('post_likes').select('post_id').in('post_id', postIds).eq('user_id', userId),
    supabase.from('post_saves').select('post_id').in('post_id', postIds).eq('user_id', userId),
  ]);
  if (likes.error) throw normalizeError(likes.error);
  if (saves.error) throw normalizeError(saves.error);
  return {
    likes: new Set((likes.data || []).map(row => String(row.post_id))),
    saves: new Set((saves.data || []).map(row => String(row.post_id))),
  };
}

export async function getSellerListings(userId: string): Promise<PostRecord[]> {
  const { data, error } = await requireClient().from('posts').select('*, author:profiles!posts_author_id_fkey(*)')
    .eq('author_id', userId).is('deleted_at', null).order('updated_at', { ascending: false });
  if (error) throw normalizeError(error);
  return data || [];
}

export async function getSellerListingViewCounts(listingIds: string[]): Promise<Map<string, number>> {
  const viewCounts = new Map<string, number>();
  const batches: string[][] = [];
  for (let index = 0; index < listingIds.length; index += 100) {
    batches.push(listingIds.slice(index, index + 100));
  }
  const results = await Promise.all(batches.map(async batch => {
    const { data, error } = await requireClient().from('marketplace_trend_scores')
      .select('listing_id,qualified_views_7d')
      .eq('scope_type', 'global')
      .eq('scope_value', 'global')
      .in('listing_id', batch);
    if (error) throw normalizeError(error);
    return data || [];
  }));
  results.flat().forEach(row => viewCounts.set(String(row.listing_id), Number(row.qualified_views_7d) || 0));
  return viewCounts;
}

export async function getListingsForModeration(): Promise<PostRecord[]> {
  const { data, error } = await requireClient().from('posts').select('*, author:profiles!posts_author_id_fkey(*)')
    .eq('status', 'pending_review').eq('moderation_status', 'pending').is('deleted_at', null)
    .order('created_at', { ascending: true }).limit(100);
  if (error) throw normalizeError(error);
  return data || [];
}

export async function getPost(postId: string): Promise<PostRecord | null> {
  const { data, error } = await requireClient().from('posts').select('*, author:profiles!posts_author_id_fkey(*)')
    .eq('id', postId).is('deleted_at', null).maybeSingle();
  if (error) throw normalizeError(error);
  return data ? { ...data, author: data.author || {} } : null;
}

export async function createPost(values: ProfileRecord): Promise<PostRecord> {
  const { data, error } = await requireClient().from('posts').insert(values).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function createPostWithUser(values: ProfileRecord, userId: string): Promise<PostRecord> {
  const { data, error } = await requireClient().from('posts').insert({ ...values, author_id: userId }).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function renameSellerListingTitles(
  sellerId: string,
  replacements: Array<{ previousName: string; nextName: string }>,
): Promise<Array<{ id: string; previousTitle: string; title: string }>> {
  const changes: Array<{ id: string; previousTitle: string; title: string }> = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await requireClient().from('posts')
      .select('id,title')
      .eq('author_id', sellerId)
      .is('deleted_at', null)
      .range(offset, offset + pageSize - 1);
    if (error) throw normalizeError(error);
    for (const post of data || []) {
      const previousTitle = String(post.title || '');
      const title = replacements.reduce(
        (current, replacement) => replaceSellerNameInTitle(current, replacement.previousName, replacement.nextName),
        previousTitle,
      );
      if (title === previousTitle) continue;
      const { error: updateError } = await requireClient().from('posts')
        .update({ title })
        .eq('id', post.id)
        .eq('author_id', sellerId)
        .is('deleted_at', null);
      if (updateError) throw normalizeError(updateError);
      changes.push({ id: String(post.id), previousTitle, title });
    }
    if (!data || data.length < pageSize) break;
  }
  return changes;
}

export async function updateListing(listingId: string, values: ProfileRecord): Promise<PostRecord> {
  const { data, error } = await requireClient().from('posts').update(values).eq('id', listingId).is('deleted_at', null).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function softDeleteListing(listingId: string, deletedAt: string): Promise<void> {
  const { error } = await requireClient().from('posts').update({
    deleted_at: deletedAt,
    status: 'archived',
    image_url: '',
    image_assets: [],
    updated_at: deletedAt,
  }).eq('id', listingId).is('deleted_at', null);
  if (error) throw normalizeError(error);
}

export function getListingMediaPublicIds(value: unknown, ownerId: string): string[] {
  const publicIds = new Set<string>();
  const visit = (item: unknown) => {
    if (typeof item === 'string') {
      let url: URL;
      try {
        url = new URL(item);
      } catch {
        return;
      }
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
      if (url.hostname !== 'res.cloudinary.com') return;
      if (!cloudName) throw new Error('Cloudinary is not configured to verify listing media.');
      if (!url.pathname.startsWith(`/${cloudName}/`)) return;
      const publicId = parseCloudinaryImagePublicId(item, cloudName);
      if (!publicId) throw new Error('A listing image could not be verified with Cloudinary.');
      if (publicId.startsWith(`posts/${ownerId}/`)) publicIds.add(publicId);
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (item && typeof item === 'object') Object.values(item).forEach(visit);
  };
  visit(value);
  return [...publicIds];
}

export async function deleteUnreferencedListingMedia(
  ownerId: string,
  publicIds: string[],
  excludeListingId?: string,
): Promise<void> {
  const candidates = new Set(publicIds.filter(publicId => publicId.startsWith(`posts/${ownerId}/`)));
  if (candidates.size === 0) return;

  const referenced = new Set<string>();
  const supabase = requireClient();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('posts')
      .select('id,image_url,image_assets')
      .is('deleted_at', null)
      .range(offset, offset + pageSize - 1);
    if (error) throw normalizeError(error);
    for (const post of data || []) {
      if (String(post.id) === excludeListingId) continue;
      getListingMediaPublicIds([post.image_url, post.image_assets], ownerId)
        .filter(publicId => candidates.has(publicId))
        .forEach(publicId => referenced.add(publicId));
    }
    if (!data || data.length < pageSize) break;
  }

  const removable = new Set([...candidates].filter(publicId => !referenced.has(publicId)));
  if (removable.size === 0) return;

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('seller_collections')
      .select('id,image_urls')
      .range(offset, offset + pageSize - 1);
    if (error) throw normalizeError(error);
    for (const collection of data || []) {
      const imageUrls = Array.isArray(collection.image_urls)
        ? collection.image_urls.filter((url: unknown): url is string => typeof url === 'string')
        : [];
      const remainingUrls = imageUrls.filter(url =>
        !getListingMediaPublicIds(url, ownerId).some(publicId => removable.has(publicId)));
      if (remainingUrls.length !== imageUrls.length) {
        const { error: updateError } = await supabase
          .from('seller_collections')
          .update({ image_urls: remainingUrls })
          .eq('id', collection.id);
        if (updateError) throw normalizeError(updateError);
      }
    }
    if (!data || data.length < pageSize) break;
  }

  for (const publicId of removable) await deleteCloudinaryImage(publicId);
}

export async function recordListingChange(listingId: string, actorId: string, action: string, changes: ProfileRecord = {}): Promise<void> {
  const { error } = await requireClient().from('listing_changes').insert({
    listing_id: listingId,
    actor_id: actorId,
    action,
    changes,
  });
  if (error) throw normalizeError(error);
}

export async function createListingReport(listingId: string, reporterId: string, reason: string, details: string): Promise<void> {
  const { error } = await requireClient().from('listing_reports').insert({
    listing_id: listingId,
    reporter_id: reporterId,
    reason,
    details,
  });
  if (error) throw normalizeError(error);
}

export async function getListingReports(): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient().from('listing_reports')
    .select('*, listing:posts!listing_reports_listing_id_fkey(title), reporter:profiles!listing_reports_reporter_id_fkey(name, email)')
    .eq('status', 'open').order('created_at', { ascending: false }).limit(200);
  if (error) throw normalizeError(error);
  return data || [];
}

export async function updateListingReport(options: {
  reportId: string;
  status: 'reviewed' | 'dismissed';
  actorId: string;
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('resolve_marketplace_listing_report', {
    p_report_id: options.reportId,
    p_actor_id: options.actorId,
    p_status: options.status,
    p_reason: options.reason,
  });
  if (error) throw normalizeError(error);
}

export async function deletePost(postId: string): Promise<void> {
  const { error } = await requireClient().from('posts').delete().eq('id', postId);
  if (error) throw normalizeError(error);
}

export async function deleteMessage(messageId: string): Promise<void> {
  const { error } = await requireClient().from('messages').delete().eq('id', messageId);
  if (error) throw normalizeError(error);
}

export async function getPostInteractions(postId: string): Promise<{ likes: string[]; saves: string[] }> {
  const [likes, saves] = await Promise.all([
    requireClient().from('post_likes').select('user_id').eq('post_id', postId),
    requireClient().from('post_saves').select('user_id').eq('post_id', postId),
  ]);
  if (likes.error) throw normalizeError(likes.error);
  if (saves.error) throw normalizeError(saves.error);
  return {
    likes: (likes.data || []).map(item => String(item.user_id)),
    saves: (saves.data || []).map(item => String(item.user_id)),
  };
}

export async function toggleLike(postId: string, userId: string): Promise<{ isLiked: boolean; likesCount: number }> {
  const { data, error } = await requireClient().rpc('toggle_marketplace_reaction', {
    p_post_id: postId,
    p_user_id: userId,
    p_reaction_type: 'like',
  });
  if (error) throw normalizeError(error);
  if (!data || typeof data.isActive !== 'boolean' || typeof data.likesCount !== 'number') {
    throw new Error('Supabase returned an invalid marketplace like result.');
  }
  return { isLiked: data.isActive, likesCount: data.likesCount };
}

export async function toggleSave(postId: string, userId: string): Promise<{ isSaved: boolean; savesCount: number }> {
  const { data, error } = await requireClient().rpc('toggle_marketplace_reaction', {
    p_post_id: postId,
    p_user_id: userId,
    p_reaction_type: 'save',
  });
  if (error) throw normalizeError(error);
  if (!data || typeof data.isActive !== 'boolean' || typeof data.savesCount !== 'number') {
    throw new Error('Supabase returned an invalid marketplace save result.');
  }
  return { isSaved: data.isActive, savesCount: data.savesCount };
}

export async function getMarketplaceReviews(options: {
  type: MarketplaceReviewType;
  targetId: string;
  viewerId?: string;
  limit?: number;
  cursor?: MarketplaceReviewCursor;
}): Promise<ProfileRecord> {
  const supabase = requireClient();
  const table = options.type === 'listing' ? 'listing_reviews' : 'seller_reviews';
  const targetField = options.type === 'listing' ? 'listing_id' : 'seller_id';
  const relation = options.type === 'listing' ? 'listing_reviews_reviewer_id_fkey' : 'seller_reviews_reviewer_id_fkey';
  const limit = Math.min(50, Math.max(1, options.limit || 20));
  let reviewsQuery = supabase.from(table)
    .select(`*, reviewer:profiles!${relation}(id,name,avatar_url)`)
    .eq(targetField, options.targetId)
    .eq('moderation_status', 'published')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1);
  if (options.cursor) {
    reviewsQuery = reviewsQuery.or(`created_at.lt.${options.cursor.createdAt},and(created_at.eq.${options.cursor.createdAt},id.lt.${options.cursor.id})`);
  }

  const [summaryResult, reviewsResult, ownReviewResult] = await Promise.all([
    supabase.from('review_rating_summaries').select('*')
      .eq('target_type', options.type).eq('target_id', options.targetId).maybeSingle(),
    reviewsQuery,
    options.viewerId
      ? supabase.from(table).select('*').eq(targetField, options.targetId)
          .eq('reviewer_id', options.viewerId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (summaryResult.error) throw normalizeError(summaryResult.error);
  if (reviewsResult.error) throw normalizeError(reviewsResult.error);
  if (ownReviewResult.error) throw normalizeError(ownReviewResult.error);

  const allReviews = reviewsResult.data || [];
  const ownReview = ownReviewResult.data || null;
  const publishedReviews = allReviews.slice(0, limit);
  const reviews = ownReview && ownReview.moderation_status !== 'published'
    && !publishedReviews.some(review => String(review.id) === String(ownReview.id))
    ? [ownReview, ...publishedReviews]
    : publishedReviews;
  const reviewIds = reviews.map(review => String(review.id));
  let helpfulCounts: Record<string, { helpfulCount?: number; viewerFoundHelpful?: boolean }> = {};
  if (reviewIds.length) {
    const helpfulResult = await supabase.rpc('get_marketplace_review_helpful_counts', {
      p_review_type: options.type,
      p_review_ids: reviewIds,
      p_viewer_id: options.viewerId || null,
    });
    if (helpfulResult.error) {
      if (!isMissingRpcFunction(helpfulResult.error, 'get_marketplace_review_helpful_counts')) {
        throw normalizeError(helpfulResult.error);
      }
      console.warn('Review helpful-count tracking is unavailable; returning reviews without helpful counts.');
    } else if (helpfulResult.data && typeof helpfulResult.data === 'object') {
      helpfulCounts = helpfulResult.data as Record<string, { helpfulCount?: number; viewerFoundHelpful?: boolean }>;
    }
  }

  return {
    summary: summaryResult.data || {
      raw_average: 0,
      eligible_review_count: 0,
      rating_distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      confidence_adjusted_rating: null,
      prior_mean: 3.5,
      prior_strength: 20,
      baseline_scope: 'global_default',
      config_version: 'bayes-v1',
    },
    reviews: reviews.map(review => ({
      ...review,
      review_type: options.type,
      helpful_count: helpfulCounts[String(review.id)]?.helpfulCount || 0,
      viewer_found_helpful: helpfulCounts[String(review.id)]?.viewerFoundHelpful || false,
    })),
    hasMore: allReviews.length > limit,
    nextCursor: allReviews.length > limit && reviews.length
      ? Buffer.from(JSON.stringify({
          createdAt: String(reviews[reviews.length - 1].created_at),
          id: String(reviews[reviews.length - 1].id),
        })).toString('base64url')
      : null,
    ownReview: ownReview ? { ...ownReview, review_type: options.type } : null,
  };
}

export async function getMarketplaceReviewSummaries(
  targetType: 'listing' | 'seller',
  targetIds: string[],
): Promise<Map<string, ProfileRecord>> {
  const ids = Array.from(new Set(targetIds.filter(id =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id),
  ))).slice(0, 48);
  if (!ids.length) return new Map();
  const { data, error } = await requireClient().from('review_rating_summaries')
    .select('target_id,raw_average,eligible_review_count,confidence_adjusted_rating')
    .eq('target_type', targetType)
    .in('target_id', ids);
  if (error) throw normalizeError(error);
  return new Map((data || []).map(summary => [String(summary.target_id), {
    average: Number(summary.raw_average) || 0,
    count: Number(summary.eligible_review_count) || 0,
    confidenceAdjustedRating: summary.confidence_adjusted_rating === null
      ? null
      : Number(summary.confidence_adjusted_rating),
  }]));
}

export async function getSellerReviewSummaries(sellerIds: string[]): Promise<ProfileRecord[]> {
  const ids = Array.from(new Set(sellerIds.filter(id =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id),
  ))).slice(0, 50);
  if (!ids.length) return [];
  const { data, error } = await requireClient().from('review_rating_summaries')
    .select('target_id,raw_average,eligible_review_count,confidence_adjusted_rating')
    .eq('target_type', 'seller')
    .in('target_id', ids);
  if (error) throw normalizeError(error);
  return (data || []).map(summary => ({
    sellerId: String(summary.target_id),
    average: Number(summary.raw_average) || 0,
    count: Number(summary.eligible_review_count) || 0,
    confidenceAdjustedRating: summary.confidence_adjusted_rating === null
      ? null
      : Number(summary.confidence_adjusted_rating),
  }));
}

export async function submitMarketplaceReview(values: {
  type: MarketplaceReviewType;
  targetId: string;
  reviewerId: string;
  rating: number;
  reviewText: string;
  categoryBreakdown: Record<string, number>;
  contextListingId?: string;
}): Promise<ProfileRecord> {
  const { data, error } = await requireClient().rpc('submit_marketplace_review', {
    p_review_type: values.type,
    p_target_id: values.targetId,
    p_reviewer_id: values.reviewerId,
    p_rating: values.rating,
    p_review_text: values.reviewText,
    p_category_breakdown: values.categoryBreakdown,
    p_firsthand_attested: true,
    p_context_listing_id: values.contextListingId || null,
  });
  if (error) throw normalizeError(error);
  if (!data || typeof data !== 'object') throw new Error('Supabase returned an invalid review.');
  return data as ProfileRecord;
}

export async function publishMarketplaceReview(type: MarketplaceReviewType, reviewId: string): Promise<void> {
  const table = type === 'listing' ? 'listing_reviews' : 'seller_reviews';
  const { error } = await requireClient().from(table)
    .update({ moderation_status: 'published', moderation_note: '' })
    .eq('id', reviewId);
  if (error) throw normalizeError(error);
}

export async function getReviewModerationQueue(): Promise<ProfileRecord[]> {
  const supabase = requireClient();
  const [listingReviews, sellerReviews, appeals, reports] = await Promise.all([
    supabase.from('listing_reviews')
      .select('*, reviewer:profiles!listing_reviews_reviewer_id_fkey(id,name,email), seller:profiles!listing_reviews_seller_id_fkey(id,name,shop_name), listing:posts!listing_reviews_listing_id_fkey(id,title)')
      .eq('moderation_status', 'pending').order('created_at', { ascending: true }).limit(100),
    supabase.from('seller_reviews')
      .select('*, reviewer:profiles!seller_reviews_reviewer_id_fkey(id,name,email), seller:profiles!seller_reviews_seller_id_fkey(id,name,shop_name)')
      .eq('moderation_status', 'pending').order('created_at', { ascending: true }).limit(100),
    supabase.from('review_appeals').select('*').eq('status', 'open').order('created_at', { ascending: true }).limit(100),
    supabase.from('review_reports')
      .select('*, reporter:profiles!review_reports_reporter_id_fkey(id,name,email)')
      .eq('status', 'open').order('created_at', { ascending: true }).limit(100),
  ]);
  if (listingReviews.error) throw normalizeError(listingReviews.error);
  if (sellerReviews.error) throw normalizeError(sellerReviews.error);
  if (appeals.error) throw normalizeError(appeals.error);
  if (reports.error) throw normalizeError(reports.error);
  const listingReportIds = (reports.data || []).filter(report => report.review_type === 'listing').map(report => String(report.review_id));
  const sellerReportIds = (reports.data || []).filter(report => report.review_type === 'seller').map(report => String(report.review_id));
  const [reportedListings, reportedSellers] = await Promise.all([
    listingReportIds.length
      ? supabase.from('listing_reviews').select('id,rating,review_text,listing:posts!listing_reviews_listing_id_fkey(id,title)').in('id', listingReportIds)
      : Promise.resolve({ data: [], error: null }),
    sellerReportIds.length
      ? supabase.from('seller_reviews').select('id,rating,review_text').in('id', sellerReportIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (reportedListings.error) throw normalizeError(reportedListings.error);
  if (reportedSellers.error) throw normalizeError(reportedSellers.error);
  const reportReviewById = new Map<string, ProfileRecord>(
    [...(reportedListings.data || []), ...(reportedSellers.data || [])]
      .map(review => [String(review.id), review]),
  );
  return [
    ...(listingReviews.data || []).map(review => ({ ...review, review_type: 'listing' })),
    ...(sellerReviews.data || []).map(review => ({ ...review, review_type: 'seller' })),
    ...(appeals.data || []).map(appeal => ({ ...appeal, queue_type: 'appeal' })),
    ...(reports.data || []).map(report => ({
      ...report,
      queue_type: 'report',
      review: reportReviewById.get(String(report.review_id)) || null,
    })),
  ].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export async function moderateMarketplaceReview(options: {
  type: MarketplaceReviewType;
  reviewId: string;
  actorId: string;
  decision: ReviewModerationStatus;
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('moderate_marketplace_review', {
    p_review_type: options.type,
    p_review_id: options.reviewId,
    p_actor_id: options.actorId,
    p_decision: options.decision,
    p_reason: options.reason,
  });
  if (error) throw normalizeError(error);
}

export async function respondToMarketplaceReview(options: {
  type: MarketplaceReviewType;
  reviewId: string;
  sellerId: string;
  response: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('respond_to_marketplace_review', {
    p_review_type: options.type,
    p_review_id: options.reviewId,
    p_seller_id: options.sellerId,
    p_response: options.response,
  });
  if (error) throw normalizeError(error);
}

export async function toggleReviewHelpful(options: {
  type: MarketplaceReviewType;
  reviewId: string;
  voterId: string;
}): Promise<{ helpfulCount: number; helpful: boolean }> {
  const { data, error } = await requireClient().rpc('toggle_marketplace_review_helpful', {
    p_review_type: options.type,
    p_review_id: options.reviewId,
    p_voter_id: options.voterId,
  });
  if (error) throw normalizeError(error);
  if (!data || typeof data !== 'object') throw new Error('Supabase returned an invalid helpful vote result.');
  return data as { helpfulCount: number; helpful: boolean };
}

export async function reportMarketplaceReview(values: {
  type: MarketplaceReviewType;
  reviewId: string;
  reporterId: string;
  reason: string;
  details: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('create_marketplace_review_report', {
    p_review_type: values.type,
    p_review_id: values.reviewId,
    p_reporter_id: values.reporterId,
    p_reason: values.reason,
    p_details: values.details,
  });
  if (error) throw normalizeError(error);
}

export async function createMarketplaceReviewAppeal(values: {
  type: MarketplaceReviewType;
  reviewId: string;
  reviewerId: string;
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('create_marketplace_review_appeal', {
    p_review_type: values.type,
    p_review_id: values.reviewId,
    p_reviewer_id: values.reviewerId,
    p_reason: values.reason,
  });
  if (error) throw normalizeError(error);
}

export async function resolveMarketplaceReviewAppeal(options: {
  appealId: string;
  actorId: string;
  decision: 'upheld' | 'overturned';
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('resolve_marketplace_review_appeal', {
    p_appeal_id: options.appealId,
    p_actor_id: options.actorId,
    p_decision: options.decision,
    p_reason: options.reason,
  });
  if (error) throw normalizeError(error);
}

export async function updateReviewReport(options: {
  reportId: string;
  actorId: string;
  status: 'reviewed' | 'dismissed';
  resolutionNote: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('resolve_marketplace_review_report', {
    p_report_id: options.reportId,
    p_actor_id: options.actorId,
    p_decision: options.status,
    p_reason: options.resolutionNote,
  });
  if (error) throw normalizeError(error);
}

export async function getMessages(userId: string): Promise<MessageRecord[]> {
  const { data, error } = await requireClient().from('messages').select('*').or(`sender_id.eq.${userId},recipient_id.eq.${userId}`).order('timestamp', { ascending: false }).limit(500);
  if (error) throw normalizeError(error);
  return (data || []).reverse();
}

export async function getUnreadInboxCount(userId: string): Promise<number> {
  const supabase = requireClient();
  const [messages, notifications] = await Promise.all([
    supabase.from('messages').select('id', { count: 'exact', head: true }).eq('recipient_id', userId).eq('is_read', false),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('is_read', false),
  ]);
  if (messages.error) throw normalizeError(messages.error);
  if (notifications.error) throw normalizeError(notifications.error);
  return (messages.count ?? 0) + (notifications.count ?? 0);
}

export async function createMessage(values: ProfileRecord): Promise<MessageRecord> {
  const { data, error } = await requireClient().from('messages').insert(values).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function markMessagesRead(userId: string): Promise<void> {
  const { error } = await requireClient().from('messages').update({ is_read: true, read_at: new Date().toISOString() }).eq('recipient_id', userId).eq('is_read', false);
  if (error) throw normalizeError(error);
}

export async function deleteInboxRecordsOlderThan(cutoff: string): Promise<void> {
  const [messages, notifications] = await Promise.all([
    requireClient().from('messages').delete().lt('timestamp', cutoff),
    requireClient().from('notifications').delete().lt('created_at', cutoff),
  ]);
  if (messages.error) throw normalizeError(messages.error);
  if (notifications.error) throw normalizeError(notifications.error);
}

export async function getFabricRequests(userId: string): Promise<FabricRequestRecord[]> {
  const { data, error } = await requireClient().from('fabric_requests').select('*').or(`buyer_id.eq.${userId},seller_id.eq.${userId}`).order('created_at', { ascending: false }).limit(200);
  if (error) throw normalizeError(error);
  return data || [];
}

export async function createFabricRequest(values: ProfileRecord): Promise<FabricRequestRecord> {
  const { data, error } = await requireClient().from('fabric_requests').insert(values).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function updateFabricRequest(requestId: string, values: ProfileRecord): Promise<FabricRequestRecord> {
  const { data, error } = await requireClient().from('fabric_requests').update(values).eq('id', requestId).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function getNotifications(userId: string): Promise<NotificationRecord[]> {
  const { data, error } = await requireClient().from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
  if (error) throw normalizeError(error);
  return data || [];
}

export async function createNotifications(records: NotificationRecord[]): Promise<void> {
  const { error } = await requireClient().from('notifications').insert(records);
  if (error) throw normalizeError(error);
}

export async function createBroadcast(records: NotificationRecord[]): Promise<void> {
  const { error } = await requireClient().from('notifications').insert(records);
  if (error) throw normalizeError(error);
}

export async function markNotificationsRead(userId: string): Promise<void> {
  const { error } = await requireClient().from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);
  if (error) throw normalizeError(error);
}

export async function markNotificationRead(userId: string, notificationId: string): Promise<void> {
  const { error } = await requireClient()
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('id', notificationId);
  if (error) throw normalizeError(error);
}

export async function createDiscoveryEvent(values: ProfileRecord): Promise<ProfileRecord> {
  const { data, error } = await requireClient().from('discovery_events').insert(values).select('*').single();
  if (error) throw normalizeError(error);
  return data;
}

export async function getDiscoveryEvents(userId: string): Promise<ProfileRecord[]> {
  const query = requireClient().from('discovery_events').select('*').order('timestamp', { ascending: false }).limit(5000);
  const { data, error } = userId ? await query.eq('user_id', userId) : await query;
  if (error) throw normalizeError(error);
  return data || [];
}

export async function savePushToken(userId: string, token: string): Promise<void> {
  const hash = await import('node:crypto').then(({ createHash }) => createHash('sha256').update(token).digest('hex'));
  const { error } = await requireClient().from('push_tokens').upsert({ token_hash: hash, user_id: userId, token }, { onConflict: 'token_hash' });
  if (error) throw normalizeError(error);
}

export async function removePushToken(userId: string, token: string): Promise<void> {
  const hash = await import('node:crypto').then(({ createHash }) => createHash('sha256').update(token).digest('hex'));
  const { error } = await requireClient().from('push_tokens').delete().eq('token_hash', hash).eq('user_id', userId);
  if (error) throw normalizeError(error);
}

export interface WebPushSubscriptionRecord {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function getWebPushSubscriptionsForUsers(userIds: string[]): Promise<WebPushSubscriptionRecord[]> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  const records: WebPushSubscriptionRecord[] = [];
  for (let index = 0; index < uniqueIds.length; index += 200) {
    const { data, error } = await requireClient()
      .from('web_push_subscriptions')
      .select('user_id,endpoint,p256dh,auth')
      .in('user_id', uniqueIds.slice(index, index + 200));
    if (error) throw normalizeError(error);
    records.push(...(data || []));
  }
  return records;
}

export async function saveWebPushSubscription(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
): Promise<void> {
  const endpointHash = await import('node:crypto')
    .then(({ createHash }) => createHash('sha256').update(subscription.endpoint).digest('hex'));
  const { error } = await requireClient().from('web_push_subscriptions').upsert({
    endpoint_hash: endpointHash,
    user_id: userId,
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint_hash' });
  if (error) throw normalizeError(error);
}

export async function removeWebPushSubscription(userId: string, endpoint: string): Promise<void> {
  const endpointHash = await import('node:crypto')
    .then(({ createHash }) => createHash('sha256').update(endpoint).digest('hex'));
  const { error } = await requireClient()
    .from('web_push_subscriptions')
    .delete()
    .eq('endpoint_hash', endpointHash)
    .eq('user_id', userId);
  if (error) throw normalizeError(error);
}

export async function uploadImage(userId: string, folder: string, fileName: string, buffer: Buffer, contentType: string): Promise<{ url: string; path: string }> {
  if (!contentType.startsWith('image/')) throw new Error('Only image media can be stored through this upload path.');
  const uploaded = await uploadCloudinaryImage(buffer, `${folder}/${userId}`, fileName);
  return { url: uploaded.url, path: `cloudinary:${uploaded.publicId}` };
}

export async function deleteUpload(publicId: string): Promise<void> {
  if (!publicId || publicId.includes('..')) return;
  if (publicId.startsWith('cloudinary:')) {
    await deleteCloudinaryImage(publicId.slice('cloudinary:'.length));
    return;
  }
  const { error } = await requireClient().storage.from('uploads').remove([publicId]);
  if (error) throw normalizeError(error);
}

export async function deleteUserUploads(userId: string): Promise<void> {
  const supabase = requireClient();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('seller_collections')
      .select('id,image_urls')
      .range(offset, offset + pageSize - 1);
    if (error) throw normalizeError(error);
    for (const collection of data || []) {
      const imageUrls = Array.isArray(collection.image_urls)
        ? collection.image_urls.filter((url: unknown): url is string => typeof url === 'string')
        : [];
      const remainingUrls = imageUrls.filter(url => getListingMediaPublicIds(url, userId).length === 0);
      if (remainingUrls.length !== imageUrls.length) {
        const { error: updateError } = await supabase
          .from('seller_collections')
          .update({ image_urls: remainingUrls })
          .eq('id', collection.id);
        if (updateError) throw normalizeError(updateError);
      }
    }
    if (!data || data.length < pageSize) break;
  }

  await deleteCloudinaryUserMedia(userId);
  const storage = supabase.storage.from('uploads');
  const pendingFolders = ['profiles', 'posts', 'atelier', 'stories'].map(folder => `${folder}/${userId}`);

  while (pendingFolders.length > 0) {
    const folder = pendingFolders.pop()!;
    let offset = 0;
    const pageSize = 1000;
    const files: string[] = [];

    while (true) {
      const { data, error } = await storage.list(folder, { limit: pageSize, offset });
      if (error) throw normalizeError(error);
      if (!data?.length) break;

      files.push(...data.filter(item => item.id).map(item => `${folder}/${item.name}`));
      pendingFolders.push(...data.filter(item => !item.id).map(item => `${folder}/${item.name}`));
      if (data.length < pageSize) break;
      offset += pageSize;
    }

    for (let index = 0; index < files.length; index += 100) {
      const { error } = await storage.remove(files.slice(index, index + 100));
      if (error) throw normalizeError(error);
    }
  }
}

export async function getPromoPlans(): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient().from('settings').select('data').eq('id', 'promoPlans').maybeSingle();
  if (error) throw normalizeError(error);
  return data?.data?.plans || [];
}

export async function getPromoPlansData(): Promise<ProfileRecord[]> {
  return getPromoPlans();
}

export async function savePromoPlans(values: ProfileRecord[]): Promise<ProfileRecord[]> {
  const { data, error } = await requireClient().from('settings').upsert({ id: 'promoPlans', data: { plans: values } }, { onConflict: 'id' }).select('data').single();
  if (error) throw normalizeError(error);
  return data.data.plans || [];
}
