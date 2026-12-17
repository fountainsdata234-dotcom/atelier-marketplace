const SITEMAP_URL_LIMIT = 45_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SitemapEntry {
  url: string;
  lastModified?: string | null;
}

export function getPublicHandle(profile: Record<string, unknown>): string | null {
  const handle = String(profile.handle || '').trim().replace(/^@/, '').toLowerCase();
  return /^[a-z0-9._-]+$/.test(handle) ? handle : null;
}

export function isIndexableMerchant(
  profile: Record<string, unknown>,
  isPublicProfileVisible: (profile: Record<string, unknown>) => boolean,
): boolean {
  return (profile.role === 'tailor' || profile.role === 'fabric_seller')
    && profile.is_blocked !== true
    && profile.isBlocked !== true
    && Boolean(getPublicHandle(profile))
    && isPublicProfileVisible(profile);
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export function buildPublicSitemapEntries(
  profiles: Array<Record<string, unknown>>,
  posts: Array<Record<string, unknown>>,
  isPublicProfileVisible: (profile: Record<string, unknown>) => boolean,
): SitemapEntry[] {
  const entries: SitemapEntry[] = [
    { url: 'https://www.fabsattire.com/' },
    { url: 'https://www.fabsattire.com/marketplace' },
    { url: 'https://www.fabsattire.com/artisan' },
    { url: 'https://www.fabsattire.com/about' },
    { url: 'https://www.fabsattire.com/privacy' },
    { url: 'https://www.fabsattire.com/terms' },
    { url: 'https://www.fabsattire.com/contact' },
  ];
  const merchantsById = new Map<string, Record<string, unknown>>();

  profiles.forEach(profile => {
    if (!isIndexableMerchant(profile, isPublicProfileVisible)) return;
    const handle = getPublicHandle(profile);
    const id = String(profile.id || '');
    if (!handle || !id) return;
    merchantsById.set(id, profile);
    entries.push({
      url: `https://www.fabsattire.com/@${encodeURIComponent(handle)}`,
      lastModified: isoDate(profile.updated_at || profile.created_at),
    });
  });

  posts.forEach(post => {
    const authorId = String(post.author_id || post.authorId || '');
    const author = merchantsById.get(authorId);
    const handle = author ? getPublicHandle(author) : null;
    const id = String(post.id || '');
    if (!author || !handle || !UUID_PATTERN.test(id)
      || post.status !== 'published'
      || post.moderation_status !== 'approved'
      || post.deleted_at
      || post.deletedAt
      || post.is_blocked === true
      || post.isBlocked === true
      || post.availability === 'unavailable'
      || post.availability === 'sold_out'
      || !post.published_at) return;

    entries.push({
      url: `https://www.fabsattire.com/@${encodeURIComponent(handle)}/post/${encodeURIComponent(id)}`,
      lastModified: isoDate(post.updated_at || post.published_at),
    });
  });

  return entries;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderUrlSet(entries: SitemapEntry[]): string {
  const urls = entries.map(entry => [
    '  <url>',
    `    <loc>${escapeXml(entry.url)}</loc>`,
    ...(entry.lastModified ? [`    <lastmod>${escapeXml(entry.lastModified)}</lastmod>`] : []),
    '  </url>',
  ].join('\n')).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

export function renderSitemap(entries: SitemapEntry[], part?: number): string | null {
  const partCount = Math.ceil(entries.length / SITEMAP_URL_LIMIT);
  if (part !== undefined) {
    if (!Number.isInteger(part) || part < 1 || part > partCount) return null;
    const start = (part - 1) * SITEMAP_URL_LIMIT;
    return renderUrlSet(entries.slice(start, start + SITEMAP_URL_LIMIT));
  }
  if (partCount <= 1) return renderUrlSet(entries);

  const sitemapUrls = Array.from({ length: partCount }, (_, index) =>
    `  <sitemap><loc>https://www.fabsattire.com/sitemap-part/${index + 1}</loc></sitemap>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls}\n</sitemapindex>`;
}

function httpsImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function buildProfilePageStructuredData(
  profile: Record<string, unknown>,
  url: string,
  name: string,
  description: string,
  imageUrl: string,
): Record<string, unknown> {
  const image = httpsImage(imageUrl);
  const mainEntity: Record<string, unknown> = {
    '@type': profile.role === 'fabric_seller' ? 'Organization' : 'Person',
    name,
    url,
    ...(image ? { image } : {}),
    ...(description ? { description } : {}),
  };
  return { '@context': 'https://schema.org', '@type': 'ProfilePage', url, mainEntity };
}

export function buildProductStructuredData(
  post: Record<string, unknown>,
  sellerName: string,
  url: string,
  imageUrl: string,
): Record<string, unknown> | null {
  if (post.listing_type !== 'CLOTHING' && post.listing_type !== 'FABRIC') return null;
  const image = httpsImage(imageUrl);
  const name = typeof post.title === 'string' ? post.title.trim() : '';
  const currency = typeof post.currency === 'string' ? post.currency.trim().toUpperCase() : '';
  const lowPrice = Number(post.price_min);
  const highPrice = post.price_max == null ? lowPrice : Number(post.price_max);
  if (!image || !name || !/^[A-Z]{3}$/.test(currency)
    || !Number.isFinite(lowPrice) || lowPrice <= 0
    || !Number.isFinite(highPrice) || highPrice < lowPrice) return null;

  const offerType = highPrice > lowPrice ? 'AggregateOffer' : 'Offer';
  const availability = post.stock_quantity === 0
    ? 'https://schema.org/OutOfStock'
    : post.availability === 'limited'
      ? 'https://schema.org/LimitedAvailability'
      : post.availability === 'made_to_order'
        ? 'https://schema.org/MadeToOrder'
        : 'https://schema.org/InStock';
  const offer: Record<string, unknown> = {
    '@type': offerType,
    priceCurrency: currency,
    availability,
    url,
    seller: { '@type': 'Organization', name: sellerName },
    ...(offerType === 'AggregateOffer'
      ? { lowPrice, highPrice }
      : { price: lowPrice }),
  };

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    image: [image],
    url,
    ...(typeof post.description === 'string' && post.description.trim()
      ? { description: post.description.trim().slice(0, 5000) }
      : {}),
    brand: { '@type': 'Brand', name: sellerName },
    offers: offer,
  };
}
