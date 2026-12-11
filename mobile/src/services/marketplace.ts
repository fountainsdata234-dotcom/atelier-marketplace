import * as SQLite from 'expo-sqlite';
import type { ClothPost, MarketplaceFeedPage, MarketplaceFeedQuery } from '../../../src/types';

const API_ORIGIN = (process.env.EXPO_PUBLIC_API_URL || 'https://atelier-marketplace.onrender.com')
  .trim()
  .replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 15_000;
const DATABASE_NAME = 'fabsattire-offline.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDatabase() {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME).then(async (database) => {
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS public_feed_cache (
          cache_key TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS public_listing_cache (
          listing_id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      return database;
    });
  }
  return databasePromise;
}

export async function getMarketplaceFeed(query: MarketplaceFeedQuery): Promise<MarketplaceFeedPage> {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_ORIGIN}/api/marketplace/feed?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'Marketplace listings could not be loaded. Please try again.';
      throw new Error(message);
    }
    if (
      !body
      || typeof body !== 'object'
      || !('items' in body)
      || !Array.isArray(body.items)
      || !('hasMore' in body)
      || typeof body.hasMore !== 'boolean'
    ) {
      throw new Error('The marketplace returned an unexpected response.');
    }
    return body as MarketplaceFeedPage;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The marketplace took too long to respond. Check your connection and retry.');
    }
    if (error instanceof TypeError) {
      throw new Error('The marketplace is unavailable. Check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getCachedFeed(cacheKey: string): Promise<MarketplaceFeedPage | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ payload: string; updated_at: string }>(
    'SELECT payload, updated_at FROM public_feed_cache WHERE cache_key = ?',
    cacheKey,
  );
  if (!row) return null;
  try {
    const page = JSON.parse(row.payload) as MarketplaceFeedPage;
    await cacheListings(database, page.items, row.updated_at);
    return page;
  } catch {
    await database.runAsync('DELETE FROM public_feed_cache WHERE cache_key = ?', cacheKey);
    throw new Error('Saved marketplace data could not be read and was removed from this device.');
  }
}

export async function saveCachedFeed(cacheKey: string, page: MarketplaceFeedPage): Promise<void> {
  const database = await getDatabase();
  const updatedAt = new Date().toISOString();
  await database.runAsync(
    `INSERT INTO public_feed_cache (cache_key, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
    cacheKey,
    JSON.stringify(page),
    updatedAt,
  );
  await cacheListings(database, page.items, updatedAt);
  await database.runAsync(`
    DELETE FROM public_feed_cache
    WHERE cache_key NOT IN (
      SELECT cache_key
      FROM public_feed_cache
      ORDER BY updated_at DESC
      LIMIT 20
    )
  `);
}

export async function getCachedListing(listingId: string): Promise<ClothPost | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM public_listing_cache WHERE listing_id = ?',
    listingId,
  );
  if (!row) return null;
  try {
    const listing = JSON.parse(row.payload) as ClothPost;
    if (!listing || typeof listing !== 'object' || listing.id !== listingId) {
      throw new Error('Saved listing data did not match the requested listing.');
    }
    return listing;
  } catch {
    await database.runAsync('DELETE FROM public_listing_cache WHERE listing_id = ?', listingId);
    throw new Error('Saved listing details could not be read and were removed from this device.');
  }
}

async function cacheListings(
  database: SQLite.SQLiteDatabase,
  listings: ClothPost[],
  updatedAt: string,
): Promise<void> {
  for (const listing of listings.slice(0, 320)) {
    await database.runAsync(
      `INSERT INTO public_listing_cache (listing_id, payload, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(listing_id) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      listing.id,
      JSON.stringify(listing),
      updatedAt,
    );
  }
  await database.runAsync(`
    DELETE FROM public_listing_cache
    WHERE listing_id NOT IN (
      SELECT listing_id
      FROM public_listing_cache
      ORDER BY updated_at DESC
      LIMIT 320
    )
  `);
}
