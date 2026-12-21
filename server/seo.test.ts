import { describe, expect, it } from 'vitest';
import {
  buildProductStructuredData,
  buildPublicSitemapEntries,
  isIndexableMerchant,
  renderSitemap,
} from './seo.js';

const publicProfile = (overrides: Record<string, unknown> = {}) => ({
  id: 'merchant-1',
  role: 'fabric_seller',
  handle: 'maker_shop',
  is_blocked: false,
  ...overrides,
});

const publicPost = (overrides: Record<string, unknown> = {}) => ({
  id: '123e4567-e89b-42d3-a456-426614174000',
  author_id: 'merchant-1',
  title: 'Handwoven fabric',
  description: 'A cotton handwoven fabric.',
  status: 'published',
  moderation_status: 'approved',
  availability: 'available',
  published_at: '2026-12-01T10:00:00.000Z',
  listing_type: 'FABRIC',
  currency: 'NGN',
  price_min: 12000,
  price_max: 15000,
  ...overrides,
});

describe('public SEO index', () => {
  it('only indexes public merchant profiles and their approved, available posts', () => {
    const profiles = [
      publicProfile(),
      publicProfile({ id: 'blocked', handle: 'blocked', is_blocked: true }),
      publicProfile({ id: 'private', handle: 'private', is_blocked: false, role: 'buyer' }),
    ];
    const posts = [
      publicPost(),
      publicPost({ id: '123e4567-e89b-42d3-a456-426614174001', moderation_status: 'pending' }),
      publicPost({ id: '123e4567-e89b-42d3-a456-426614174002', availability: 'unavailable' }),
      publicPost({ id: '123e4567-e89b-42d3-a456-426614174003', author_id: 'blocked' }),
    ];

    const entries = buildPublicSitemapEntries(profiles, posts, profile => profile.handle !== 'blocked');

    expect(entries.map(entry => entry.url)).toContain('https://www.fabsattire.com/@maker_shop');
    expect(entries.map(entry => entry.url)).toContain(
      'https://www.fabsattire.com/@maker_shop/post/123e4567-e89b-42d3-a456-426614174000',
    );
    expect(entries).toHaveLength(9);
    expect(isIndexableMerchant(publicProfile({ handle: 'not valid' }), () => true)).toBe(false);
  });

  it('returns sitemap XML and safely escapes URLs', () => {
    const xml = renderSitemap([{ url: 'https://www.fabsattire.com/@maker?x=1&y=2' }]);

    expect(xml).toContain('<urlset');
    expect(xml).toContain('https://www.fabsattire.com/@maker?x=1&amp;y=2');
  });

  it('adds Product structured data only for priced clothing and fabric listings', () => {
    const product = buildProductStructuredData(
      publicPost(),
      'Maker Shop',
      'https://www.fabsattire.com/@maker_shop/post/123e4567-e89b-42d3-a456-426614174000',
      'https://images.example.com/fabric.jpg',
    );

    expect(product?.['@type']).toBe('Product');
    expect(product?.offers).toMatchObject({
      '@type': 'AggregateOffer',
      priceCurrency: 'NGN',
      lowPrice: 12000,
      highPrice: 15000,
    });
    expect(buildProductStructuredData(
      publicPost({ listing_type: 'TAILOR_PORTFOLIO' }),
      'Maker Shop',
      'https://www.fabsattire.com/@maker_shop/post/123e4567-e89b-42d3-a456-426614174000',
      'https://images.example.com/portfolio.jpg',
    )).toBeNull();
    expect(buildProductStructuredData(
      publicPost({ currency: '' }),
      'Maker Shop',
      'https://www.fabsattire.com/@maker_shop/post/123e4567-e89b-42d3-a456-426614174000',
      'https://images.example.com/fabric.jpg',
    )).toBeNull();
  });
});
