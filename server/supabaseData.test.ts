import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildMarketplaceCursorFilter, getListingMediaPublicIds, isMissingRpcFunction, type MarketplaceCursor } from './supabaseData.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('marketplace keyset pagination', () => {
  it('keeps Newest Uploads strictly ordered by publication time and stable id', () => {
    const cursor: MarketplaceCursor = {
      sort: 'newest',
      values: ['2026-10-15T11:00:00.000Z', '00000000-0000-4000-8000-000000000001'],
    };

    expect(buildMarketplaceCursorFilter('newest', cursor)).toBe(
      'published_at.lt.2026-10-15T11:00:00.000Z,'
      + 'and(published_at.eq.2026-10-15T11:00:00.000Z,id.lt.00000000-0000-4000-8000-000000000001)',
    );
  });

  describe('listing media cleanup IDs', () => {
    it('collects only verified Cloudinary assets belonging to the listing owner', () => {
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'atelier-test');
      const publicIds = getListingMediaPublicIds([
        'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/posts/user-123/photo.jpg',
        'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/posts/user-123/photo-thumb.jpg',
        'https://res.cloudinary.com/atelier-test/image/upload/v1740000000/posts/user-1234/other.jpg',
        'https://res.cloudinary.com/other-account/image/upload/v1740000000/posts/user-123/foreign.jpg',
        'https://example.com/image.jpg',
      ], 'user-123');

      expect(publicIds).toEqual([
        'posts/user-123/photo',
        'posts/user-123/photo-thumb',
      ]);
    });

    it('rejects malformed media paths from the configured Cloudinary account', () => {
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'atelier-test');

      expect(() => getListingMediaPublicIds(
        'https://res.cloudinary.com/atelier-test/image/upload/posts/user-123/%2e%2e/image.jpg',
        'user-123',
      )).toThrow('could not be verified');
    });
  });

  it('does not use promotion status as an organic relevance cursor', () => {
    const cursor: MarketplaceCursor = {
      sort: 'relevance',
      values: [8.5, '2026-10-15T11:00:00.000Z', '00000000-0000-4000-8000-000000000001'],
    };

    expect(buildMarketplaceCursorFilter('relevance', cursor)).toBe(
      'popularity_score.lt.8.5,'
      + 'and(popularity_score.eq.8.5,published_at.lt.2026-10-15T11:00:00.000Z),'
      + 'and(popularity_score.eq.8.5,published_at.eq.2026-10-15T11:00:00.000Z,id.lt.00000000-0000-4000-8000-000000000001)',
    );
  });

  it('keeps deterministic tie breakers for popularity sorting', () => {
    const cursor: MarketplaceCursor = {
      sort: 'popularity',
      values: [8.5, '2026-10-15T11:00:00.000Z', '00000000-0000-4000-8000-000000000001'],
    };

    expect(buildMarketplaceCursorFilter('popularity', cursor)).toBe(
      'popularity_score.lt.8.5,'
      + 'and(popularity_score.eq.8.5,published_at.lt.2026-10-15T11:00:00.000Z),'
      + 'and(popularity_score.eq.8.5,published_at.eq.2026-10-15T11:00:00.000Z,id.lt.00000000-0000-4000-8000-000000000001)',
    );
  });

  describe('database RPC compatibility detection', () => {
    it('recognizes PostgREST missing-function responses for the requested RPC', () => {
      expect(isMissingRpcFunction({
        code: 'PGRST202',
        message: 'Could not find the function public.record_marketplace_recommendation_impression',
      }, 'record_marketplace_recommendation_impression')).toBe(true);
    });

    it('does not treat other RPC failures as missing migrations', () => {
      expect(isMissingRpcFunction({
        code: 'PGRST202',
        message: 'Could not find the function public.other_function',
      }, 'record_marketplace_recommendation_impression')).toBe(false);
      expect(isMissingRpcFunction({
        code: 'XX000',
        message: 'Database connection failed',
      }, 'record_marketplace_recommendation_impression')).toBe(false);
    });
  });

  it('includes null prices after non-null prices in ascending order', () => {
    const cursor: MarketplaceCursor = {
      sort: 'price_asc',
      values: [25, '2026-10-15T11:00:00.000Z', '00000000-0000-4000-8000-000000000001'],
    };

    expect(buildMarketplaceCursorFilter('price_asc', cursor)).toBe(
      'or(price_min.gt.25,price_min.is.null),'
      + 'and(price_min.eq.25,published_at.lt.2026-10-15T11:00:00.000Z),'
      + 'and(price_min.eq.25,published_at.eq.2026-10-15T11:00:00.000Z,id.lt.00000000-0000-4000-8000-000000000001)',
    );
  });

  it('continues within the null-price tail without returning priced rows', () => {
    const cursor: MarketplaceCursor = {
      sort: 'price_desc',
      values: [null, '2026-10-15T11:00:00.000Z', '00000000-0000-4000-8000-000000000001'],
    };

    expect(buildMarketplaceCursorFilter('price_desc', cursor)).toBe(
      'and(price_min.is.null,published_at.lt.2026-10-15T11:00:00.000Z),'
      + 'and(price_min.is.null,published_at.eq.2026-10-15T11:00:00.000Z,id.lt.00000000-0000-4000-8000-000000000001)',
    );
  });
});
