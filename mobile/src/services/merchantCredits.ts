import * as SQLite from 'expo-sqlite';

const API_ORIGIN = (process.env.EXPO_PUBLIC_API_URL || 'https://atelier-marketplace.onrender.com')
  .trim()
  .replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 15_000;
const DATABASE_NAME = 'fabsattire-offline.db';

export interface CreditPackage {
  id: string;
  name: string;
  priceNgn: number;
  credits: number;
  label?: string;
  isActive: boolean;
}

export interface CreditLedgerEntry {
  id: string;
  action: string;
  credits: number;
  createdAt: string;
  description: string;
}

export interface CreditMission {
  id: string;
  name: string;
  description: string;
  rewardCredits: number;
  progress: number;
  target: number;
  status: 'available' | 'in_progress' | 'claimable' | 'claimed';
}

export interface CreditWalletSnapshot {
  wallet: {
    purchasedCredits: number;
    bonusCredits: number;
    totalCredits: number;
  };
  packages: CreditPackage[];
  history: CreditLedgerEntry[];
  historyNextCursor: string | null;
  missions: CreditMission[];
}

export interface CachedCreditWallet {
  snapshot: CreditWalletSnapshot;
  syncedAt: string;
}

export interface CreditPurchaseInitialization {
  authorizationUrl: string;
  reference: string;
}

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDatabase() {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME).then(async (database) => {
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS merchant_credit_cache (
          user_id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          synced_at TEXT NOT NULL
        );
      `);
      return database;
    });
  }
  return databasePromise;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isCreditWalletSnapshot(value: unknown): value is CreditWalletSnapshot {
  if (!isRecord(value) || !isRecord(value.wallet)) return false;
  const wallet = value.wallet;
  return Number.isFinite(wallet.purchasedCredits)
    && Number.isFinite(wallet.bonusCredits)
    && Number.isFinite(wallet.totalCredits)
    && Array.isArray(value.packages)
    && Array.isArray(value.history)
    && (value.historyNextCursor === null || typeof value.historyNextCursor === 'string')
    && Array.isArray(value.missions);
}

async function request<T>(
  path: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = isRecord(body) && typeof body.error === 'string'
        ? body.error
        : 'The wallet service could not complete this request.';
      throw new Error(message);
    }
    if (body === null) throw new Error('The wallet service returned an empty response.');
    return body as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The wallet service took too long to respond. Check your connection and retry.');
    }
    if (error instanceof TypeError) {
      throw new Error('The wallet service is unavailable. Check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchCreditWallet(accessToken: string, cursor?: string): Promise<CreditWalletSnapshot> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const value: unknown = await request(`/api/merchant-credits${query}`, accessToken);
  if (!isCreditWalletSnapshot(value)) {
    throw new Error('The wallet service returned an unexpected response.');
  }
  return value;
}

export async function cacheCreditWallet(userId: string, snapshot: CreditWalletSnapshot): Promise<void> {
  const database = await getDatabase();
  const syncedAt = new Date().toISOString();
  await database.runAsync(
    `INSERT INTO merchant_credit_cache (user_id, payload, synced_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       payload = excluded.payload,
       synced_at = excluded.synced_at`,
    userId,
    JSON.stringify(snapshot),
    syncedAt,
  );
}

export async function getCachedCreditWallet(userId: string): Promise<CachedCreditWallet | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ payload: string; synced_at: string }>(
    'SELECT payload, synced_at FROM merchant_credit_cache WHERE user_id = ?',
    userId,
  );
  if (!row) return null;
  try {
    const snapshot: unknown = JSON.parse(row.payload);
    if (!isCreditWalletSnapshot(snapshot)) throw new Error('Cached wallet data is invalid.');
    return { snapshot, syncedAt: row.synced_at };
  } catch {
    await database.runAsync('DELETE FROM merchant_credit_cache WHERE user_id = ?', userId);
    throw new Error('Saved wallet data could not be read and was removed from this device.');
  }
}

export function initializeCreditPurchase(accessToken: string, packageId: string) {
  return request<CreditPurchaseInitialization>('/api/merchant-credits/purchases/initialize', accessToken, {
    method: 'POST',
    body: JSON.stringify({ packageId }),
  });
}

export function verifyCreditPurchase(accessToken: string, reference: string) {
  return request<{ status: 'successful' | 'pending'; credits?: number }>(
    `/api/merchant-credits/purchases/verify?reference=${encodeURIComponent(reference)}`,
    accessToken,
  );
}

export function claimCreditMission(accessToken: string, missionId: string) {
  return request<{ creditsAwarded: number }>(
    `/api/merchant-credits/missions/${encodeURIComponent(missionId)}/claim`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) },
  );
}
