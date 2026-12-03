export const MIN_INDEXABLE_COLLECTION_TITLE_LENGTH = 5;
export const MIN_INDEXABLE_COLLECTION_DESCRIPTION_LENGTH = 60;
export const MIN_INDEXABLE_COLLECTION_IMAGES = 3;

export interface CollectionIndexingReadiness {
  isIndexable: boolean;
  titleReady: boolean;
  descriptionReady: boolean;
  imagesReady: boolean;
  validImageCount: number;
  missingRequirements: string[];
}

export interface CollectionSitemapEntry {
  id: string;
  handle: string;
  title: string;
  description: string;
  imageUrls: string[];
  createdAt?: string;
}

export function getPublicCollectionImageUrls(imageUrls: string[] = []): string[] {
  const images = new Set<string>();
  for (const candidate of imageUrls) {
    if (typeof candidate !== 'string') continue;
    try {
      const imageUrl = new URL(candidate.trim());
      if (imageUrl.protocol !== 'https:' || imageUrl.username || imageUrl.password) continue;
      imageUrl.hash = '';
      images.add(imageUrl.href);
    } catch {
      continue;
    }
  }
  return Array.from(images);
}

export function getCollectionIndexingReadiness(input: {
  title?: string;
  description?: string;
  imageUrls?: string[];
}, sellerIsPublic = true): CollectionIndexingReadiness {
  const title = (input.title || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const description = (input.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const images = getPublicCollectionImageUrls(input.imageUrls);

  const titleReady = title.length >= MIN_INDEXABLE_COLLECTION_TITLE_LENGTH;
  const descriptionReady = description.length >= MIN_INDEXABLE_COLLECTION_DESCRIPTION_LENGTH;
  const imagesReady = images.length >= MIN_INDEXABLE_COLLECTION_IMAGES;
  const missingRequirements: string[] = [];

  if (!sellerIsPublic) missingRequirements.push('Make sure your merchant profile is public and active.');
  if (!titleReady) missingRequirements.push(`Use a collection name with at least ${MIN_INDEXABLE_COLLECTION_TITLE_LENGTH} characters.`);
  if (!descriptionReady) missingRequirements.push(`Add a useful description with at least ${MIN_INDEXABLE_COLLECTION_DESCRIPTION_LENGTH} characters.`);
  if (!imagesReady) {
    missingRequirements.push(`Add ${MIN_INDEXABLE_COLLECTION_IMAGES - images.length} more unique HTTPS image${MIN_INDEXABLE_COLLECTION_IMAGES - images.length === 1 ? '' : 's'}.`);
  }

  return {
    isIndexable: sellerIsPublic && titleReady && descriptionReady && imagesReady,
    titleReady,
    descriptionReady,
    imagesReady,
    validImageCount: images.length,
    missingRequirements,
  };
}

const xmlEscape = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

const getCollectionPath = (handle: string, collectionId: string) => {
  const slug = handle.replace(/^@/, '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  return `/@${encodeURIComponent(slug)}/collection/${encodeURIComponent(collectionId)}`;
};

export function buildCollectionImageSitemap(entries: CollectionSitemapEntry[], siteOrigin: string): string {
  const urls = entries.flatMap(entry => {
    const readiness = getCollectionIndexingReadiness(entry);
    if (!readiness.isIndexable) return [];

    const pageUrl = new URL(getCollectionPath(entry.handle, entry.id), siteOrigin).href;
    const lastmodTime = Date.parse(entry.createdAt || '');
    const lastmod = Number.isFinite(lastmodTime)
      ? `<lastmod>${new Date(lastmodTime).toISOString().slice(0, 10)}</lastmod>`
      : '';
    const images = getPublicCollectionImageUrls(entry.imageUrls).map((imageUrl, index) => (
      `<image:image><image:loc>${xmlEscape(imageUrl)}</image:loc><image:title>${xmlEscape(`${entry.title} - Look ${index + 1}`)}</image:title></image:image>`
    )).join('');

    return [`<url><loc>${xmlEscape(pageUrl)}</loc>${lastmod}${images}</url>`];
  });

  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.join('')}</urlset>`;
}
